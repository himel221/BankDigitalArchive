using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Security;
using BankArchive.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BankArchive.Api.Controllers;

public sealed record RoleRequest(string? Name, string? Description, int? Level, int? CopyFromRoleId);
public sealed record RolePermissionsRequest(List<string>? Permissions);

[Route("api/roles")]
public sealed class RolesController(ArchiveDbContext db, RbacService rbac, AuditService audit, Notifier notifier) : ApiControllerBase
{
    private const string Module = "Roles";

    /// <summary>The permission model (screens x actions, dependencies, SoD rules). Not secret: any signed-in user.</summary>
    [HttpGet("/api/rbac/registry")]
    [SelfService]
    public IActionResult Registry() => Ok(PermissionRegistry.Describe());

    [HttpGet]
    [RequirePermission("SEC.ROLES.VIEW")]
    public async Task<IActionResult> List()
    {
        var roles = await db.Roles.OrderByDescending(r => r.Level).ThenBy(r => r.Name)
            .Select(r => new { r.Id, r.Code, r.Name, r.Description, r.Level, r.IsSystem, r.IsActive, r.UpdatedAt, members = r.UserRoles.Count() })
            .ToListAsync();
        var codes = await rbac.AllRoleCodesAsync();
        return Ok(roles.Select(r =>
        {
            var held = PermissionRegistry.Effective(codes.GetValueOrDefault(r.Id) ?? new HashSet<string>());
            return new
            {
                r.Id, r.Code, r.Name, r.Description, r.Level, r.IsSystem, r.IsActive, r.UpdatedAt, r.members,
                permissions = held.Count,
                privileged = held.Count(PermissionRegistry.Privileged.Contains),
                sodConflicts = PermissionRegistry.SodConflicts(held).Count(),
                screens = PermissionRegistry.VisibleScreens(held).Count(),
            };
        }));
    }

    [HttpGet("{id:int}")]
    [RequirePermission("SEC.ROLES.VIEW")]
    public async Task<IActionResult> Get(int id)
    {
        var role = await db.Roles.FirstOrDefaultAsync(r => r.Id == id);
        if (role == null) return NotFound(new { message = "Role not found." });
        var held = PermissionRegistry.Normalize(await rbac.RoleCodesAsync(id));
        var now = DateTime.UtcNow;
        var members = await db.UserRoles.Where(ur => ur.RoleId == id).OrderBy(ur => ur.User.UserName)
            .Select(ur => new
            {
                ur.UserId, ur.User.UserName, name = (ur.User.FirstName + " " + ur.User.LastName).Trim(), ur.User.IsActive,
                department = ur.User.Department != null ? ur.User.Department.Name : null,
                ur.AssignedAt, ur.ExpiresAt, expired = ur.ExpiresAt != null && ur.ExpiresAt <= now,
                assignedBy = ur.AssignedBy != null ? ur.AssignedBy.UserName : null,
            }).ToListAsync();
        var heldSet = held.ToHashSet();
        return Ok(new
        {
            role = new { role.Id, role.Code, role.Name, role.Description, role.Level, role.IsSystem, role.IsActive, role.CreatedAt, role.UpdatedAt },
            permissions = held,
            members,
            sodConflicts = PermissionRegistry.SodConflicts(heldSet).Select(s => new { s.Id, s.First, s.Second, s.Risk }),
            editor = new
            {
                canEdit = Me.Has("SEC.ROLES.EDIT"),
                canDelete = Me.Has("SEC.ROLES.DELETE") && !role.IsSystem && members.Count == 0,
                lockedReason = LockedReason(role),
                // Rights the editor does not hold are greyed out: they can neither give nor take them.
                assignable = Me.IsSuperUser ? PermissionRegistry.AllPermissions : PermissionRegistry.AllPermissions.Where(Me.Has).ToList(),
                isOwnRole = await IsOwnRoleAsync(role),
            },
        });
    }

    [HttpPost]
    [RequirePermission("SEC.ROLES.CREATE")]
    public async Task<IActionResult> Create([FromBody] RoleRequest r)
    {
        var name = Format.Clean(r.Name, 100);
        if (name == null) return Error("Role name is required.");
        if (await db.Roles.AnyAsync(x => x.Name == name)) return Error($"A role named \"{name}\" already exists.", 409);

        IEnumerable<string> start = PermissionRegistry.NewRolePermissions;
        Role? source = null;
        if (r.CopyFromRoleId != null)
        {
            source = await db.Roles.FirstOrDefaultAsync(x => x.Id == r.CopyFromRoleId);
            if (source == null) return Error("The role to copy from does not exist.");
            // Copy only what the creator may give.
            start = (await rbac.RoleCodesAsync(source.Id)).Where(c => Me.IsSuperUser || Me.Has(c));
        }
        var role = new Role
        {
            Name = name, Description = Format.Clean(r.Description, 500), Code = await UniqueCodeAsync(name),
            Level = Math.Clamp(r.Level ?? 20, 1, 99),
        };
        db.Roles.Add(role);
        await db.SaveChangesAsync();
        var (added, _) = await rbac.SetRolePermissionsAsync(role, start, Me.Id);
        await audit.LogAsync(AuditAction.Create, Module,
            $"Created role \"{role.Name}\"" + (source != null ? $" as a copy of \"{source.Name}\"" : ""), "Role", role.Id, role.Name,
            new { added = PermissionRegistry.Labels(added) });
        return Done($"Role \"{role.Name}\" created. Set its permissions in the matrix.", new { role.Id });
    }

    [HttpPut("{id:int}")]
    [RequirePermission("SEC.ROLES.EDIT")]
    public async Task<IActionResult> Update(int id, [FromBody] RoleRequest r)
    {
        var role = await db.Roles.FirstOrDefaultAsync(x => x.Id == id);
        if (role == null) return NotFound(new { message = "Role not found." });
        var name = Format.Clean(r.Name, 100);
        if (name == null) return Error("Role name is required.");
        if (await db.Roles.AnyAsync(x => x.Id != id && x.Name == name)) return Error($"A role named \"{name}\" already exists.", 409);
        var description = Format.Clean(r.Description, 500);
        var level = role.Code == PermissionRegistry.RoleSuperAdmin ? role.Level : Math.Clamp(r.Level ?? role.Level, 1, 99);
        var changes = AuditService.Diff(("name", role.Name, name), ("description", role.Description, description), ("level", role.Level, level));
        if (changes.Count == 0) return Done("No changes were made.");
        role.Name = name;
        role.Description = description;
        role.Level = level;
        role.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.Update, Module, $"Updated role \"{role.Name}\"", "Role", role.Id, role.Name, changes);
        return Done($"Role \"{role.Name}\" saved.");
    }

    /// <summary>Saves the permission matrix of a role. Applies immediately to every member.</summary>
    [HttpPut("{id:int}/permissions")]
    [RequirePermission("SEC.ROLES.EDIT")]
    public async Task<IActionResult> SetPermissions(int id, [FromBody] RolePermissionsRequest r)
    {
        var role = await db.Roles.FirstOrDefaultAsync(x => x.Id == id);
        if (role == null) return NotFound(new { message = "Role not found." });
        var locked = LockedReason(role);
        if (locked != null) return Error(locked, 403);

        var current = await rbac.RoleCodesAsync(id);
        // Rights the editor does not hold are not shown as editable: keep them exactly as they are.
        var kept = RbacService.BeyondOwnRights(Me, current);
        var posted = (r.Permissions ?? new()).Where(c => Me.IsSuperUser || Me.Has(c));
        var wanted = PermissionRegistry.Normalize(posted.Concat(kept)).ToHashSet();

        if (current.Contains("SEC.ROLES.EDIT") && !wanted.Contains("SEC.ROLES.EDIT") && await IsOwnRoleAsync(role))
            return Error("You cannot remove permission-editing rights from your own role.", 403);
        var escalation = RbacService.BeyondOwnRights(Me, wanted.Except(current));
        if (escalation.Count > 0)
            return Error("You can only give rights that you hold yourself. Not allowed: " + string.Join(", ", PermissionRegistry.Labels(escalation)) + ".", 403);

        var (added, removed) = await rbac.SetRolePermissionsAsync(role, wanted, Me.Id);
        if (added.Count == 0 && removed.Count == 0) return Done("No changes were made.");
        var members = await db.UserRoles.Where(ur => ur.RoleId == id).Select(ur => ur.UserId).ToListAsync();
        await audit.LogAsync(AuditAction.PermissionChange, Module, $"Changed permissions of role \"{role.Name}\" ({members.Count} member(s) affected)",
            "Role", role.Id, role.Name, new { added = PermissionRegistry.Labels(added), removed = PermissionRegistry.Labels(removed) });
        foreach (var userId in members.Where(u => u != Me.Id))
            await notifier.NotifyAsync(userId, $"The permissions of your role \"{role.Name}\" were changed by {Me.User.UserName}.", save: false);
        await db.SaveChangesAsync();
        var conflicts = PermissionRegistry.SodConflicts(PermissionRegistry.Effective(wanted)).Select(s => s.Risk).ToList();
        return Done($"Permissions of \"{role.Name}\" saved. They apply immediately to {members.Count} user(s).",
            new { added = added.Count, removed = removed.Count, sodWarnings = conflicts });
    }

    [HttpPost("{id:int}/toggle")]
    [RequirePermission("SEC.ROLES.EDIT")]
    public async Task<IActionResult> Toggle(int id)
    {
        var role = await db.Roles.FirstOrDefaultAsync(x => x.Id == id);
        if (role == null) return NotFound(new { message = "Role not found." });
        if (role.Code == PermissionRegistry.RoleSuperAdmin) return Error("The System Administrator role cannot be disabled.");
        if (role.IsActive && await IsOwnRoleAsync(role)) return Error("You cannot disable the role you are using to manage roles.");
        role.IsActive = !role.IsActive;
        role.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        var members = await db.UserRoles.CountAsync(ur => ur.RoleId == id);
        var state = role.IsActive ? "Enabled" : "Disabled";
        await audit.LogAsync(role.IsActive ? AuditAction.Activate : AuditAction.Deactivate, Module,
            $"{state} role \"{role.Name}\" ({members} member(s) affected)", "Role", role.Id, role.Name);
        return Done($"Role \"{role.Name}\" {state.ToLowerInvariant()}." +
                    (role.IsActive ? "" : " Its members lose these permissions until the role is re-enabled."));
    }

    [HttpDelete("{id:int}")]
    [RequirePermission("SEC.ROLES.DELETE")]
    public async Task<IActionResult> Delete(int id)
    {
        var role = await db.Roles.FirstOrDefaultAsync(x => x.Id == id);
        if (role == null) return NotFound(new { message = "Role not found." });
        if (role.IsSystem) return Error("System roles cannot be deleted.");
        var members = await db.UserRoles.CountAsync(ur => ur.RoleId == id);
        if (members > 0) return Error($"\"{role.Name}\" is assigned to {members} user(s). Reassign them first.", 409);
        await audit.LogAsync(AuditAction.Delete, Module, $"Deleted role \"{role.Name}\"", "Role", role.Id, role.Name);
        db.Roles.Remove(role);
        await db.SaveChangesAsync();
        return Done($"Role \"{role.Name}\" deleted.");
    }

    // ------------------------------------------------------------------------
    private string? LockedReason(Role role)
    {
        if (role.Code == PermissionRegistry.RoleSuperAdmin) return "The System Administrator role always has full access.";
        if (!Me.Has("SEC.ROLES.EDIT")) return "You can view this role but not change its permissions.";
        return null;
    }

    /// <summary>True if a non-superuser is working on a role they hold themselves.</summary>
    private async Task<bool> IsOwnRoleAsync(Role role)
    {
        if (Me.IsSuperUser) return false;
        var me = Me.Id;
        var roleId = role.Id;
        return await db.UserRoles.AnyAsync(ur => ur.RoleId == roleId && ur.UserId == me);
    }

    private async Task<string> UniqueCodeAsync(string name)
    {
        var chars = name.ToUpperInvariant().Replace(' ', '_').Where(c => char.IsAsciiLetterOrDigit(c) || c == '_').ToArray();
        var core = new string(chars);
        var baseCode = core.Length == 0 ? "ROLE" : core.Length > 30 ? core[..30] : core;
        var code = baseCode;
        var n = 1;
        while (await db.Roles.AnyAsync(r => r.Code == code)) code = $"{baseCode}_{++n}";
        return code;
    }
}
