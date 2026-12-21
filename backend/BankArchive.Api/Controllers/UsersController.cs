using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Security;
using BankArchive.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BankArchive.Api.Controllers;

public sealed record RoleAssignment(int RoleId, DateTime? ExpiresAt);

public sealed record UserCreateRequest(string? UserName, string? Email, string? FirstName, string? LastName, string? EmployeeId,
    string? Designation, string? Phone, int? DepartmentId, List<RoleAssignment>? Roles, string? Password);

public sealed record UserUpdateRequest(string? Email, string? FirstName, string? LastName, string? EmployeeId,
    string? Designation, string? Phone, int? DepartmentId);

public sealed record UserRolesRequest(List<RoleAssignment>? Roles);
public sealed record UserStatusRequest(string? Action);

public sealed class UserQuery
{
    public string? Q { get; set; }
    public int? Role { get; set; }
    public int? Department { get; set; }
    public string? Status { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 20;
}

[Route("api/users")]
public sealed class UsersController(
    ArchiveDbContext db,
    RbacService rbac,
    PasswordService passwords,
    AuditService audit,
    Notifier notifier,
    FileStorage storage) : ApiControllerBase
{
    private const string Module = "Users";

    public static IQueryable<User> Filter(ArchiveDbContext db, UserQuery f)
    {
        IQueryable<User> q = db.Users;
        var text = f.Q?.Trim();
        if (!string.IsNullOrEmpty(text))
            q = q.Where(u => u.UserName.Contains(text) || u.FirstName.Contains(text) || u.LastName.Contains(text)
                             || u.Email.Contains(text) || (u.EmployeeId != null && u.EmployeeId.Contains(text)));
        if (f.Role != null) q = q.Where(u => u.UserRoles.Any(ur => ur.RoleId == f.Role));
        if (f.Department != null) q = q.Where(u => u.DepartmentId == f.Department);
        q = f.Status switch
        {
            "active" => q.Where(u => u.IsActive),
            "inactive" => q.Where(u => !u.IsActive && u.ApprovedAt != null),
            "pending" => q.Where(u => !u.IsActive && u.ApprovedAt == null),
            _ => q,
        };
        return q.OrderByDescending(u => u.DateJoined);
    }

    // ======================================================================== directory
    [HttpGet]
    [RequirePermission("SEC.USERS.VIEW")]
    public async Task<IActionResult> List([FromQuery] UserQuery query)
    {
        var page = await Filter(db, query).Include(u => u.Department).Include(u => u.UserRoles).ThenInclude(ur => ur.Role)
            .AsSplitQuery().ToPageAsync(query.Page, query.PageSize, 20);
        var items = new List<object>();
        var now = DateTime.UtcNow;
        foreach (var u in page.Items)
        {
            items.Add(new
            {
                u.Id, u.UserName, u.DisplayName, u.Email, u.EmployeeId, u.Designation, u.IsSuperUser, u.LastLogin, u.DateJoined,
                status = u.StatusLabel,
                avatarUrl = AuthController.AvatarUrl(u.AvatarPath),
                department = u.Department?.Name,
                roles = u.UserRoles.Select(ur => new
                {
                    ur.Role.Id, ur.Role.Name, ur.ExpiresAt,
                    active = ur.Role.IsActive && (ur.ExpiresAt == null || ur.ExpiresAt > now),
                }),
                manageable = u.Id != Me.Id && await rbac.CanManageUserAsync(Me, u),
            });
        }
        return Ok(new
        {
            page = new PageResult<object>(items, page.Page, page.PageSize, page.Total, page.TotalPages),
            stats = new
            {
                total = await db.Users.CountAsync(),
                active = await db.Users.CountAsync(u => u.IsActive),
                pending = await db.Users.CountAsync(u => !u.IsActive && u.ApprovedAt == null),
                inactive = await db.Users.CountAsync(u => !u.IsActive && u.ApprovedAt != null),
            },
        });
    }

    /// <summary>Roles the signed-in administrator may assign, and departments.</summary>
    [HttpGet("options")]
    [RequirePermission("SEC.USERS.VIEW")]
    public async Task<IActionResult> Options()
    {
        var roles = await db.Roles.OrderByDescending(r => r.Level).ThenBy(r => r.Name).ToListAsync();
        var codes = await rbac.AllRoleCodesAsync();
        var list = new List<object>();
        foreach (var r in roles)
        {
            var error = await rbac.RoleAssignmentErrorAsync(Me, r);
            list.Add(new
            {
                r.Id, r.Name, r.Code, r.Description, r.IsActive, r.Level,
                permissionCount = PermissionRegistry.Effective(codes.GetValueOrDefault(r.Id) ?? new HashSet<string>()).Count,
                assignable = error == null, reason = error,
            });
        }
        return Ok(new
        {
            roles = list,
            departments = await db.Departments.Where(d => d.IsActive).OrderBy(d => d.Name).Select(d => new { d.Id, d.Name, d.Code }).ToListAsync(),
        });
    }

    [HttpGet("{id:int}")]
    [RequirePermission("SEC.USERS.VIEW")]
    public async Task<IActionResult> Get(int id)
    {
        var target = await db.Users.Include(u => u.Department).FirstOrDefaultAsync(u => u.Id == id);
        if (target == null) return NotFound(new { message = "User not found." });
        var manageable = await rbac.CanManageUserAsync(Me, target);
        var canEdit = manageable && Me.Has("SEC.USERS.EDIT");
        var isSelf = target.Id == Me.Id;
        var now = DateTime.UtcNow;

        var assignments = await db.UserRoles.Where(ur => ur.UserId == id).OrderByDescending(ur => ur.Role.Level)
            .Select(ur => new
            {
                ur.RoleId, ur.Role.Name, ur.Role.Code, ur.Role.Description, roleActive = ur.Role.IsActive, ur.AssignedAt, ur.ExpiresAt,
                assignedBy = ur.AssignedBy != null ? ur.AssignedBy.UserName : null,
                active = ur.Role.IsActive && (ur.ExpiresAt == null || ur.ExpiresAt > now),
            }).ToListAsync();
        var effective = await rbac.GetUserPermissionsAsync(target);
        var approvedBy = target.ApprovedById == null ? null
            : await db.Users.Where(u => u.Id == target.ApprovedById).Select(u => u.UserName).FirstOrDefaultAsync();

        return Ok(new
        {
            user = new
            {
                target.Id, target.UserName, target.Email, target.FirstName, target.LastName, target.DisplayName,
                target.EmployeeId, target.Designation, target.Phone, target.DepartmentId, department = target.Department?.Name,
                target.IsActive, target.IsSuperUser, status = target.StatusLabel, target.DateJoined, target.LastLogin,
                target.MustChangePassword, target.PasswordChangedAt, target.ApprovedAt, approvedBy,
                avatarUrl = AuthController.AvatarUrl(target.AvatarPath),
            },
            roles = assignments,
            effectivePermissions = PermissionRegistry.AllPermissions.Where(effective.Contains),
            menu = PermissionRegistry.VisibleScreens(effective).Select(s => s.Key),
            sodConflicts = PermissionRegistry.SodConflicts(effective).Select(s => new { s.Id, s.Risk, first = PermissionRegistry.PermissionLabels[s.First], second = PermissionRegistry.PermissionLabels[s.Second] }),
            privilegedCount = effective.Count(PermissionRegistry.Privileged.Contains),
            sessions = await db.UserSessions.Where(s => s.UserId == id && s.RevokedAt == null && s.ExpiresAt > now)
                .OrderByDescending(s => s.LastActivityAt)
                .Select(s => new { s.Id, s.CreatedAt, s.LastActivityAt, s.ExpiresAt, s.IpAddress, s.Browser, s.Os, s.Device }).ToListAsync(),
            loginHistory = await db.LoginLogs.Where(l => l.UserId == id || l.UserName == target.UserName)
                .OrderByDescending(l => l.CreatedAt).Take(20)
                .Select(l => new { l.Id, l.Event, l.Reason, l.IpAddress, l.Browser, l.Os, l.Device, l.CreatedAt }).ToListAsync(),
            activity = await db.AuditLogs.Where(l => l.UserId == id).OrderByDescending(l => l.CreatedAt).Take(20)
                .Select(l => new { l.Id, l.Action, l.Module, l.Description, l.Status, l.CreatedAt }).ToListAsync(),
            access = new
            {
                isSelf,
                manageable = manageable && !isSelf,
                canEdit,
                canChangeRoles = canEdit && (!isSelf || Me.IsSuperUser),
                canResetPassword = canEdit && !isSelf,
                canEndSessions = canEdit,
                canApprove = Me.Has("SEC.USERS.APPROVE") && manageable && target.IsPendingApproval,
                canDeactivate = Me.Has("SEC.USERS.DELETE") && manageable && !isSelf,
                canDelete = Me.Has("SEC.USERS.DELETE") && manageable && !isSelf,
            },
        });
    }

    // ======================================================================== lifecycle
    [HttpPost]
    [RequirePermission("SEC.USERS.CREATE")]
    public async Task<IActionResult> Create([FromBody] UserCreateRequest r)
    {
        var userName = (r.UserName ?? "").Trim();
        var email = (r.Email ?? "").Trim();
        var firstName = (r.FirstName ?? "").Trim();
        var errors = new List<string>();
        if (userName.Length < 3) errors.Add("Username must be at least 3 characters.");
        else if (!System.Text.RegularExpressions.Regex.IsMatch(userName, @"^[A-Za-z0-9._-]{3,150}$"))
            errors.Add("Username may contain only letters, numbers, dots, hyphens and underscores.");
        else if (await db.Users.AnyAsync(u => u.UserName == userName)) errors.Add("That username is already taken.");
        if (!AuthController.IsEmail(email)) errors.Add("Please enter a valid email address.");
        else if (await db.Users.AnyAsync(u => u.Email == email)) errors.Add("That email address is already registered.");
        if (firstName.Length == 0) errors.Add("First name is required.");
        var department = r.DepartmentId == null ? null : await db.Departments.FirstOrDefaultAsync(d => d.Id == r.DepartmentId && d.IsActive);
        if (r.DepartmentId != null && department == null) errors.Add("Please select a valid department.");

        var requested = (r.Roles ?? new()).GroupBy(x => x.RoleId).Select(g => g.First()).ToList();
        if (requested.Count == 0) errors.Add("Please select at least one role.");
        var roleIds = requested.Select(a => a.RoleId).ToList();
        var roles = await db.Roles.Where(x => roleIds.Contains(x.Id)).ToListAsync();
        foreach (var role in roles)
        {
            var error = await rbac.RoleAssignmentErrorAsync(Me, role);
            if (error != null) errors.Add(error);
        }
        if (roles.Count != requested.Count) errors.Add("One of the selected roles does not exist.");
        if (requested.Any(a => a.ExpiresAt != null && a.ExpiresAt <= DateTime.UtcNow)) errors.Add("Role expiry dates must be in the future.");

        var generated = string.IsNullOrEmpty(r.Password);
        var password = generated ? passwords.Generate() : r.Password!;
        if (!generated) errors.AddRange(passwords.Validate(password, userName, email, firstName));
        if (errors.Count > 0) return Errors(errors);

        var user = new User
        {
            UserName = userName, Email = email, FirstName = firstName, LastName = Format.Clean(r.LastName, 150) ?? "",
            EmployeeId = Format.Clean(r.EmployeeId, 30), Designation = Format.Clean(r.Designation, 100),
            Phone = Format.Clean(r.Phone, 20), DepartmentId = department?.Id, IsActive = true, MustChangePassword = true,
            ApprovedById = Me.Id, ApprovedAt = DateTime.UtcNow,
        };
        user.PasswordHash = passwords.Hash(user, password);
        foreach (var a in requested)
            user.UserRoles.Add(new UserRole { RoleId = a.RoleId, AssignedById = Me.Id, ExpiresAt = a.ExpiresAt });
        db.Users.Add(user);
        await db.SaveChangesAsync();

        await audit.LogAsync(AuditAction.Create, Module, $"Created user {user.UserName} with role(s) {string.Join(", ", roles.Select(x => x.Name))}",
            "User", user.Id, user.UserName, new { roles = roles.Select(x => x.Name), department = department?.Name });
        return Ok(new
        {
            status = "success",
            message = $"User \"{user.UserName}\" created. They must change their password at first sign-in.",
            id = user.Id,
            temporaryPassword = generated ? password : null,
        });
    }

    [HttpPut("{id:int}")]
    [RequirePermission("SEC.USERS.EDIT")]
    public async Task<IActionResult> Update(int id, [FromBody] UserUpdateRequest r)
    {
        var target = await db.Users.Include(u => u.Department).FirstOrDefaultAsync(u => u.Id == id);
        if (target == null) return NotFound(new { message = "User not found." });
        if (!await rbac.CanManageUserAsync(Me, target))
            return await Deny("SEC.USERS.EDIT", "You cannot modify an account that has more rights than you.");

        var email = (r.Email ?? "").Trim();
        var firstName = (r.FirstName ?? "").Trim();
        var errors = new List<string>();
        if (!AuthController.IsEmail(email)) errors.Add("Please enter a valid email address.");
        else if (await db.Users.AnyAsync(u => u.Id != id && u.Email == email)) errors.Add("That email address is used by another account.");
        if (firstName.Length == 0) errors.Add("First name is required.");
        var department = r.DepartmentId == null ? null : await db.Departments.FirstOrDefaultAsync(d => d.Id == r.DepartmentId && d.IsActive);
        if (r.DepartmentId != null && department == null) errors.Add("Please select a valid department.");
        if (errors.Count > 0) return Errors(errors);

        var changes = AuditService.Diff(("email", target.Email, email), ("first_name", target.FirstName, firstName),
            ("last_name", target.LastName, Format.Clean(r.LastName, 150) ?? ""), ("employee_id", target.EmployeeId, Format.Clean(r.EmployeeId, 30)),
            ("designation", target.Designation, Format.Clean(r.Designation, 100)), ("phone", target.Phone, Format.Clean(r.Phone, 20)),
            ("department", target.Department?.Name, department?.Name));
        if (changes.Count == 0) return Done("No changes were made.");

        target.Email = email;
        target.FirstName = firstName;
        target.LastName = Format.Clean(r.LastName, 150) ?? "";
        target.EmployeeId = Format.Clean(r.EmployeeId, 30);
        target.Designation = Format.Clean(r.Designation, 100);
        target.Phone = Format.Clean(r.Phone, 20);
        target.DepartmentId = department?.Id;
        target.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();

        var scopeChanged = changes.ContainsKey("department");
        await audit.LogAsync(scopeChanged ? AuditAction.PermissionChange : AuditAction.Update, Module,
            $"Updated user {target.UserName}", "User", target.Id, target.UserName, changes);
        if (scopeChanged && target.Id != Me.Id)
            await notifier.NotifyAsync(target.Id, $"Your department was changed to \"{department?.Name ?? "Not assigned"}\" by {Me.User.UserName}.");
        return Done("User details saved.");
    }

    /// <summary>Replaces the user's role assignments (each optionally time-bound).</summary>
    [HttpPut("{id:int}/roles")]
    [RequirePermission("SEC.USERS.EDIT")]
    public async Task<IActionResult> SetRoles(int id, [FromBody] UserRolesRequest r)
    {
        var target = await db.Users.FirstOrDefaultAsync(u => u.Id == id);
        if (target == null) return NotFound(new { message = "User not found." });
        if (!await rbac.CanManageUserAsync(Me, target))
            return await Deny("SEC.USERS.EDIT", "You cannot modify an account that has more rights than you.");
        if (target.Id == Me.Id && !Me.IsSuperUser) return Error("You cannot change your own roles.", 403);

        var requested = (r.Roles ?? new()).GroupBy(x => x.RoleId).Select(g => g.First()).ToList();
        if (requested.Count == 0 && !target.IsSuperUser) return Error("Please select at least one role.");
        if (requested.Any(a => a.ExpiresAt != null && a.ExpiresAt <= DateTime.UtcNow)) return Error("Role expiry dates must be in the future.");

        var current = await db.UserRoles.Include(ur => ur.Role).Where(ur => ur.UserId == id).ToListAsync();
        var roleIds = requested.Select(a => a.RoleId).ToList();
        var roles = await db.Roles.Where(x => roleIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id);
        if (roles.Count != requested.Count) return Error("One of the selected roles does not exist.");

        var errors = new List<string>();
        foreach (var a in requested)
        {
            var existing = current.FirstOrDefault(c => c.RoleId == a.RoleId);
            // New roles, and changes to the expiry of held roles, count as giving the role.
            if (existing == null || existing.ExpiresAt != a.ExpiresAt)
            {
                var error = await rbac.RoleAssignmentErrorAsync(Me, roles[a.RoleId]);
                if (error != null) errors.Add(error);
            }
        }
        if (errors.Count > 0) return Errors(errors, 403);

        var added = new List<string>();
        var removed = new List<string>();
        var changed = new List<string>();
        foreach (var c in current.Where(c => requested.All(a => a.RoleId != c.RoleId)))
        {
            removed.Add(c.Role.Name);
            db.UserRoles.Remove(c);
        }
        foreach (var a in requested)
        {
            var existing = current.FirstOrDefault(c => c.RoleId == a.RoleId);
            if (existing == null)
            {
                db.UserRoles.Add(new UserRole { UserId = id, RoleId = a.RoleId, AssignedById = Me.Id, ExpiresAt = a.ExpiresAt });
                added.Add(roles[a.RoleId].Name + (a.ExpiresAt != null ? $" (until {a.ExpiresAt:yyyy-MM-dd})" : ""));
            }
            else if (existing.ExpiresAt != a.ExpiresAt)
            {
                changed.Add($"{existing.Role.Name}: {existing.ExpiresAt?.ToString("yyyy-MM-dd") ?? "permanent"} -> {a.ExpiresAt?.ToString("yyyy-MM-dd") ?? "permanent"}");
                existing.ExpiresAt = a.ExpiresAt;
                existing.AssignedById = Me.Id;
                existing.AssignedAt = DateTime.UtcNow;
            }
        }
        if (added.Count == 0 && removed.Count == 0 && changed.Count == 0) return Done("No changes were made.");
        await db.SaveChangesAsync();

        await audit.LogAsync(AuditAction.PermissionChange, Module, $"Changed roles of {target.UserName}", "User", target.Id, target.UserName,
            new { added, removed, expiryChanged = changed });
        await notifier.NotifyAsync(target.Id, $"Your access was updated by {Me.User.UserName}: roles " +
            string.Join(", ", requested.Select(a => roles[a.RoleId].Name)) + ".");
        return Done("Role assignments saved. They apply immediately.");
    }

    [HttpPost("{id:int}/status")]
    [CheckedInAction("SEC.USERS.APPROVE", "SEC.USERS.EDIT", "SEC.USERS.DELETE")]
    public async Task<IActionResult> SetStatus(int id, [FromBody] UserStatusRequest r)
    {
        var action = r.Action ?? "";
        var needed = action switch
        {
            "approve" or "reject" => "SEC.USERS.APPROVE",
            "activate" or "force_logout" => "SEC.USERS.EDIT",
            "deactivate" => "SEC.USERS.DELETE",
            _ => null,
        };
        if (needed == null) return Error("Unknown action.");
        if (!Me.Has(needed)) return await Deny(needed);
        var target = await db.Users.FirstOrDefaultAsync(u => u.Id == id);
        if (target == null) return NotFound(new { message = "User not found." });
        if (!await rbac.CanManageUserAsync(Me, target))
            return await Deny(needed, "You cannot modify an account that has more rights than you.");
        if (target.Id == Me.Id && action is "deactivate" or "reject")
            return Error("You cannot deactivate your own account.");

        switch (action)
        {
            case "approve":
            case "activate":
                target.IsActive = true;
                if (target.ApprovedAt == null)
                {
                    target.ApprovedAt = DateTime.UtcNow;
                    target.ApprovedById = Me.Id;
                }
                await db.SaveChangesAsync();
                await audit.LogAsync(action == "approve" ? AuditAction.Approve : AuditAction.Activate, Module,
                    $"{(action == "approve" ? "Approved" : "Activated")} account {target.UserName}", "User", target.Id, target.UserName);
                await notifier.NotifyAsync(target.Id, "Your account has been approved. Welcome to the archive.", NotificationType.Success);
                return Done($"Account \"{target.UserName}\" is now active.");

            case "deactivate":
            {
                target.IsActive = false;
                var ended = await EndSessionsAsync(target.Id, "Account deactivated");
                await db.SaveChangesAsync();
                if (ended > 0)
                    await audit.LogLoginAsync(LoginEvent.ForcedLogout, target.UserName, target, "Account deactivated by administrator");
                await audit.LogAsync(AuditAction.Deactivate, Module, $"Deactivated account {target.UserName} ({ended} session(s) ended)",
                    "User", target.Id, target.UserName);
                return Done($"Account \"{target.UserName}\" deactivated and signed out everywhere.");
            }

            case "reject":
                if (target.ApprovedAt != null) return Error("Only pending requests can be rejected.");
                await audit.LogAsync(AuditAction.Reject, Module, $"Rejected account request {target.UserName}", "User", target.Id, target.UserName);
                await DeleteUserAsync(target);
                return Done($"Account request \"{target.UserName}\" rejected and removed.");

            default: // force_logout
            {
                var ended = await EndSessionsAsync(target.Id, $"Signed out by {Me.User.UserName}");
                await db.SaveChangesAsync();
                await audit.LogLoginAsync(LoginEvent.ForcedLogout, target.UserName, target, $"Signed out by {Me.User.UserName}");
                await audit.LogAsync(AuditAction.SessionRevoke, Module, $"Forced sign-out of {target.UserName} ({ended} session(s))",
                    "User", target.Id, target.UserName);
                return Done($"{ended} active session(s) ended for \"{target.UserName}\".");
            }
        }
    }

    [HttpDelete("{id:int}/sessions/{sessionId:guid}")]
    [RequirePermission("SEC.USERS.EDIT")]
    public async Task<IActionResult> EndSession(int id, Guid sessionId)
    {
        var target = await db.Users.FirstOrDefaultAsync(u => u.Id == id);
        if (target == null) return NotFound(new { message = "User not found." });
        if (!await rbac.CanManageUserAsync(Me, target))
            return await Deny("SEC.USERS.EDIT", "You cannot modify an account that has more rights than you.");
        var session = await db.UserSessions.FirstOrDefaultAsync(s => s.Id == sessionId && s.UserId == id && s.RevokedAt == null);
        if (session == null) return NotFound(new { message = "Session not found or already ended." });
        await SessionValidator.RevokeAsync(db, session, $"Ended by {Me.User.UserName}");
        await audit.LogLoginAsync(LoginEvent.ForcedLogout, target.UserName, target, $"Session ended by {Me.User.UserName}", session.Id);
        await audit.LogAsync(AuditAction.SessionRevoke, Module, $"Ended a session of {target.UserName} ({session.Browser}, {session.IpAddress})",
            "User", target.Id, target.UserName);
        return Done("Session ended.");
    }

    [HttpPost("{id:int}/reset-password")]
    [RequirePermission("SEC.USERS.EDIT")]
    public async Task<IActionResult> ResetPassword(int id)
    {
        var target = await db.Users.FirstOrDefaultAsync(u => u.Id == id);
        if (target == null) return NotFound(new { message = "User not found." });
        if (!await rbac.CanManageUserAsync(Me, target))
            return await Deny("SEC.USERS.EDIT", "You cannot modify an account that has more rights than you.");
        if (target.Id == Me.Id) return Error("Use My Account to change your own password.");
        var password = passwords.Generate();
        target.PasswordHash = passwords.Hash(target, password);
        target.MustChangePassword = true;
        target.UpdatedAt = DateTime.UtcNow;
        await EndSessionsAsync(target.Id, "Password reset by administrator");
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.PasswordReset, Module,
            $"Reset password for {target.UserName}; user must change it at next sign-in", "User", target.Id, target.UserName);
        return Ok(new
        {
            status = "success",
            message = $"Password reset for \"{target.UserName}\". All their sessions were ended.",
            temporaryPassword = password,
        });
    }

    /// <summary>Permanently deletes an account. Its documents, folders and log entries are kept.</summary>
    [HttpDelete("{id:int}")]
    [RequirePermission("SEC.USERS.DELETE")]
    public async Task<IActionResult> Delete(int id)
    {
        var target = await db.Users.FirstOrDefaultAsync(u => u.Id == id);
        if (target == null) return NotFound(new { message = "User not found." });
        if (!await rbac.CanManageUserAsync(Me, target))
            return await Deny("SEC.USERS.DELETE", "You cannot modify an account that has more rights than you.");
        if (target.Id == Me.Id) return Error("You cannot delete your own account.");
        await audit.LogAsync(AuditAction.Delete, Module, $"Deleted user {target.UserName}", "User", target.Id, target.UserName);
        await DeleteUserAsync(target);
        return Done($"User \"{target.UserName}\" deleted.");
    }

    // ------------------------------------------------------------------------
    private async Task<int> EndSessionsAsync(int userId, string reason)
    {
        var sessions = await db.UserSessions.Where(s => s.UserId == userId && s.RevokedAt == null).ToListAsync();
        foreach (var s in sessions)
        {
            s.RevokedAt = DateTime.UtcNow;
            s.RevokedReason = reason.Length > 100 ? reason[..100] : reason;
        }
        return sessions.Count;
    }

    /// <summary>Clears every reference to the user (records and logs are kept), then deletes the account.</summary>
    private async Task DeleteUserAsync(User target)
    {
        var id = target.Id;
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.Documents.Where(x => x.UploadedById == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.UploadedById, (int?)null));
        await db.Documents.Where(x => x.ApprovedById == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.ApprovedById, (int?)null));
        await db.Folders.Where(x => x.CreatedById == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.CreatedById, (int?)null));
        await db.Departments.Where(x => x.CreatedById == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.CreatedById, (int?)null));
        await db.Categories.Where(x => x.CreatedById == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.CreatedById, (int?)null));
        await db.FileTypes.Where(x => x.CreatedById == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.CreatedById, (int?)null));
        await db.Users.Where(x => x.ApprovedById == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.ApprovedById, (int?)null));
        await db.RolePermissions.Where(x => x.GrantedById == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.GrantedById, (int?)null));
        await db.UserRoles.Where(x => x.AssignedById == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.AssignedById, (int?)null));
        await db.AuditLogs.Where(x => x.UserId == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.UserId, (int?)null));
        await db.LoginLogs.Where(x => x.UserId == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.UserId, (int?)null));
        var avatar = target.AvatarPath;
        db.Users.Remove(target);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        storage.DeleteAvatar(avatar);
    }
}
