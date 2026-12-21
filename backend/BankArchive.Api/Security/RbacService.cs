using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using Microsoft.EntityFrameworkCore;

namespace BankArchive.Api.Security;

/// <summary>
/// RBAC rules on top of Permissions / Roles / RolePermissions / UserRoles:
///  * effective permissions = union of the user's active, unexpired roles; no role means no access;
///  * a right only counts while the VIEW right of its screen is held;
///  * nobody can give away, or manage an account holding, rights they do not hold themselves.
/// </summary>
public sealed class RbacService(ArchiveDbContext db)
{
    // ------------------------------------------------------------------ reading
    public async Task<IReadOnlySet<string>> GetUserPermissionsAsync(User user, CancellationToken ct = default)
    {
        if (!user.IsActive) return new HashSet<string>();
        if (user.IsSuperUser) return PermissionRegistry.AllPermissions.ToHashSet();
        var now = DateTime.UtcNow;
        var codes = await db.RolePermissions
            .Where(rp => rp.Role.IsActive && rp.Permission.IsActive
                         && rp.Role.UserRoles.Any(ur => ur.UserId == user.Id && (ur.ExpiresAt == null || ur.ExpiresAt > now)))
            .Select(rp => rp.Permission.Code)
            .Distinct()
            .ToListAsync(ct);
        return PermissionRegistry.Effective(codes);
    }

    /// <summary>Permission codes stored on a role (not filtered by the role's active flag).</summary>
    public async Task<HashSet<string>> RoleCodesAsync(int roleId, CancellationToken ct = default) =>
        (await db.RolePermissions.Where(rp => rp.RoleId == roleId && rp.Permission.IsActive)
            .Select(rp => rp.Permission.Code).ToListAsync(ct)).ToHashSet();

    public async Task<Dictionary<int, HashSet<string>>> AllRoleCodesAsync(CancellationToken ct = default) =>
        (await db.RolePermissions.Where(rp => rp.Permission.IsActive)
            .Select(rp => new { rp.RoleId, rp.Permission.Code }).ToListAsync(ct))
        .GroupBy(x => x.RoleId).ToDictionary(g => g.Key, g => g.Select(x => x.Code).ToHashSet());

    // -------------------------------------------------- privilege escalation rules
    /// <summary>The codes <paramref name="actor"/> does not hold and therefore may not give away.</summary>
    public static HashSet<string> BeyondOwnRights(ICurrentUser actor, IEnumerable<string> codes) =>
        actor.IsSuperUser ? new HashSet<string>() : codes.Where(c => !actor.Has(c)).ToHashSet();

    public async Task<bool> IsSystemAdminAsync(int userId, CancellationToken ct = default) =>
        await db.Users.AnyAsync(u => u.Id == userId && u.IsSuperUser, ct)
        || await db.UserRoles.AnyAsync(ur => ur.UserId == userId && ur.Role.Code == PermissionRegistry.RoleSuperAdmin
                                             && ur.Role.IsActive, ct);

    /// <summary>False for accounts more powerful than the actor (otherwise a password reset would hand over their rights).</summary>
    public async Task<bool> CanManageUserAsync(ICurrentUser actor, User target, CancellationToken ct = default)
    {
        if (actor.IsSuperUser) return true;
        if (target.IsSuperUser) return false;
        // Use the roles themselves: a deactivated account must not become manageable just because it has no rights now.
        var roleIds = await db.UserRoles.Where(ur => ur.UserId == target.Id).Select(ur => ur.RoleId).ToListAsync(ct);
        if (roleIds.Count == 0) return true;
        var roles = await db.Roles.Where(r => roleIds.Contains(r.Id)).ToListAsync(ct);
        var actorIsAdmin = await IsSystemAdminAsync(actor.Id, ct);
        if (roles.Any(r => r.Code == PermissionRegistry.RoleSuperAdmin) && !actorIsAdmin) return false;
        var held = new HashSet<string>();
        var codes = await AllRoleCodesAsync(ct);
        foreach (var r in roles.Where(r => r.IsActive))
            held.UnionWith(PermissionRegistry.Effective(codes.GetValueOrDefault(r.Id) ?? new HashSet<string>()));
        return BeyondOwnRights(actor, held).Count == 0;
    }

    /// <summary>Why <paramref name="actor"/> may not give <paramref name="role"/> to somebody (null if they may).</summary>
    public async Task<string?> RoleAssignmentErrorAsync(ICurrentUser actor, Role? role, CancellationToken ct = default)
    {
        if (role == null) return "Please select a role.";
        if (!role.IsActive) return $"The role \"{role.Name}\" is disabled.";
        if (role.Code == PermissionRegistry.RoleSuperAdmin && !await IsSystemAdminAsync(actor.Id, ct))
            return "Only a System Administrator can give the System Administrator role.";
        if (BeyondOwnRights(actor, await RoleCodesAsync(role.Id, ct)).Count > 0)
            return $"You cannot give the role \"{role.Name}\" because it contains rights you do not have yourself.";
        return null;
    }

    // ------------------------------------------------------------------ writing
    /// <summary>Make <paramref name="codes"/> the permissions of <paramref name="role"/>. Returns (added, removed).</summary>
    public async Task<(List<string> Added, List<string> Removed)> SetRolePermissionsAsync(
        Role role, IEnumerable<string> codes, int? actorId, CancellationToken ct = default)
    {
        var wanted = role.Code == PermissionRegistry.RoleSuperAdmin
            ? PermissionRegistry.AllPermissions.ToHashSet()
            : PermissionRegistry.Normalize(codes).ToHashSet();
        var current = await db.RolePermissions.Where(rp => rp.RoleId == role.Id).Include(rp => rp.Permission).ToListAsync(ct);
        var currentCodes = current.Select(rp => rp.Permission.Code).ToHashSet();
        var added = wanted.Except(currentCodes).ToList();
        var removed = currentCodes.Except(wanted).ToList();
        db.RolePermissions.RemoveRange(current.Where(rp => removed.Contains(rp.Permission.Code)));
        var perms = await db.Permissions.Where(p => added.Contains(p.Code)).ToListAsync(ct);
        foreach (var p in perms)
            db.RolePermissions.Add(new RolePermission { RoleId = role.Id, PermissionId = p.Id, GrantedById = actorId });
        role.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        return (added, removed);
    }
}
