using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Security;
using BankArchive.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BankArchive.Api.Controllers;

public sealed record ProfileRequest(string? FirstName, string? LastName, string? Email, string? Phone);
public sealed record PasswordChangeRequest(string? CurrentPassword, string? NewPassword, string? ConfirmPassword);

/// <summary>The signed-in user's own account. Every endpoint only touches that account.</summary>
[Route("api/account")]
[SelfService]
public sealed class AccountController(
    ArchiveDbContext db,
    PasswordService passwords,
    AuditService audit,
    Notifier notifier,
    FileStorage storage) : ApiControllerBase
{
    private const long MaxAvatarBytes = 5 * 1024 * 1024;
    private static readonly Dictionary<string, string> AvatarTypes = new()
    {
        ["image/jpeg"] = "jpg", ["image/png"] = "png", ["image/gif"] = "gif", ["image/webp"] = "webp",
    };

    [HttpGet]
    public async Task<IActionResult> Get()
    {
        var me = Me.User;
        var now = DateTime.UtcNow;
        var currentSession = Me.SessionId;
        return Ok(new
        {
            profile = new
            {
                me.Id, me.UserName, me.Email, me.FirstName, me.LastName, me.DisplayName, me.EmployeeId, me.Designation, me.Phone,
                department = me.Department?.Name, me.DateJoined, me.LastLogin, me.PasswordChangedAt,
                avatarUrl = AuthController.AvatarUrl(me.AvatarPath),
            },
            sessions = await db.UserSessions.Where(s => s.UserId == me.Id && s.RevokedAt == null && s.ExpiresAt > now)
                .OrderByDescending(s => s.LastActivityAt)
                .Select(s => new { s.Id, s.CreatedAt, s.LastActivityAt, s.IpAddress, s.Browser, s.Os, s.Device, current = s.Id == currentSession })
                .ToListAsync(),
            loginHistory = await db.LoginLogs.Where(l => l.UserId == me.Id).OrderByDescending(l => l.CreatedAt).Take(15)
                .Select(l => new { l.Id, l.Event, l.Reason, l.IpAddress, l.Browser, l.Os, l.Device, l.CreatedAt }).ToListAsync(),
            activity = await db.AuditLogs.Where(l => l.UserId == me.Id).OrderByDescending(l => l.CreatedAt).Take(15)
                .Select(l => new { l.Id, l.Action, l.Module, l.Description, l.Status, l.CreatedAt }).ToListAsync(),
            roles = await db.UserRoles.Where(ur => ur.UserId == me.Id)
                .Select(ur => new { ur.Role.Name, ur.Role.Description, ur.ExpiresAt, active = ur.Role.IsActive && (ur.ExpiresAt == null || ur.ExpiresAt > now) })
                .ToListAsync(),
            permissions = PermissionRegistry.AllPermissions.Where(Me.Has),
            passwordPolicy = passwords.PolicyText,
        });
    }

    [HttpPut("profile")]
    public async Task<IActionResult> UpdateProfile([FromBody] ProfileRequest r)
    {
        var me = Me.User;
        var firstName = (r.FirstName ?? "").Trim();
        var email = (r.Email ?? "").Trim();
        var errors = new List<string>();
        if (firstName.Length == 0) errors.Add("First name is required.");
        if (!AuthController.IsEmail(email)) errors.Add("Please enter a valid email address.");
        else if (await db.Users.AnyAsync(u => u.Id != me.Id && u.Email == email)) errors.Add("That email address is already used by another account.");
        if (errors.Count > 0) return Errors(errors);

        var lastName = Format.Clean(r.LastName, 150) ?? "";
        var phone = Format.Clean(r.Phone, 20);
        var changes = AuditService.Diff(("first_name", me.FirstName, firstName), ("last_name", me.LastName, lastName),
            ("email", me.Email, email), ("phone", me.Phone, phone));
        if (changes.Count == 0) return Done("No changes were made.");
        me.FirstName = firstName.Length > 150 ? firstName[..150] : firstName;
        me.LastName = lastName;
        me.Email = email;
        me.Phone = phone;
        me.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.Update, "Account", "Updated own profile", "User", me.Id, me.UserName, changes);
        return Done("Your profile was updated.");
    }

    [HttpPost("password")]
    [AllowDuringPasswordChange]
    public async Task<IActionResult> ChangePassword([FromBody] PasswordChangeRequest r)
    {
        var me = Me.User;
        if (!passwords.Verify(me, r.CurrentPassword ?? "").Ok)
        {
            await audit.LogAsync(AuditAction.PasswordChange, "Account", "Password change failed: wrong current password",
                "User", me.Id, me.UserName, status: "FAILED");
            return Error("Your current password is incorrect.");
        }
        var errors = new List<string>();
        if (r.NewPassword != r.ConfirmPassword) errors.Add("The two new passwords do not match.");
        else if (r.NewPassword == r.CurrentPassword) errors.Add("The new password must be different from the current one.");
        else errors.AddRange(passwords.Validate(r.NewPassword ?? "", me.UserName, me.Email, me.FirstName));
        if (errors.Count > 0) return Errors(errors);

        me.PasswordHash = passwords.Hash(me, r.NewPassword!);
        me.MustChangePassword = false;
        me.PasswordChangedAt = DateTime.UtcNow;
        me.UpdatedAt = DateTime.UtcNow;
        // Sign out every other session; this one stays.
        var keep = Me.SessionId;
        var myId = me.Id;
        var others = await db.UserSessions.Where(s => s.UserId == myId && s.RevokedAt == null && s.Id != keep).ToListAsync();
        foreach (var s in others)
        {
            s.RevokedAt = DateTime.UtcNow;
            s.RevokedReason = "Password changed";
        }
        await notifier.NotifyAsync(me.Id, "Your password was changed. If this was not you, contact IT security immediately.",
            NotificationType.Warning, "/account?tab=security", save: false);
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.PasswordChange, "Account",
            $"Changed own password ({others.Count} other session(s) signed out)", "User", me.Id, me.UserName);
        return Done("Your password was changed.");
    }

    [HttpPost("avatar")]
    [RequestSizeLimit(MaxAvatarBytes + 64 * 1024)]
    public async Task<IActionResult> UploadAvatar(IFormFile? file, CancellationToken ct)
    {
        if (file == null || file.Length == 0) return Error("Please choose an image.");
        if (file.Length > MaxAvatarBytes) return Error("The image must be smaller than 5 MB.");
        if (!AvatarTypes.TryGetValue(file.ContentType, out var ext)) return Error("Please upload a JPG, PNG, GIF or WebP image.");
        if (!await LooksLikeImageAsync(file, ext)) return Error("The file is not a valid image.");
        var me = Me.User;
        var old = me.AvatarPath;
        me.AvatarPath = await storage.SaveAvatarAsync(file, ext, ct);
        me.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        storage.DeleteAvatar(old);
        await audit.LogAsync(AuditAction.Update, "Account", "Changed profile picture", "User", me.Id, me.UserName);
        return Done("Profile picture updated.", new { avatarUrl = AuthController.AvatarUrl(me.AvatarPath) });
    }

    [HttpDelete("avatar")]
    public async Task<IActionResult> RemoveAvatar()
    {
        var me = Me.User;
        if (me.AvatarPath == null) return Done("No profile picture to remove.");
        storage.DeleteAvatar(me.AvatarPath);
        me.AvatarPath = null;
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.Update, "Account", "Removed profile picture", "User", me.Id, me.UserName);
        return Done("Profile picture removed.");
    }

    [HttpDelete("sessions/{id:guid}")]
    public async Task<IActionResult> EndSession(Guid id)
    {
        var myId = Me.Id;
        var session = await db.UserSessions.FirstOrDefaultAsync(s => s.Id == id && s.UserId == myId && s.RevokedAt == null);
        if (session == null) return NotFound(new { message = "Session not found or already ended." });
        if (session.Id == Me.SessionId) return Error("Use Sign out to end the current session.");
        await SessionValidator.RevokeAsync(db, session, "Ended by the user");
        await audit.LogLoginAsync(LoginEvent.ForcedLogout, Me.User.UserName, Me.User, "Ended by the user from another session", session.Id);
        return Done("Session ended.");
    }

    /// <summary>Checks the file signature, so a renamed file is not stored as a picture.</summary>
    private static async Task<bool> LooksLikeImageAsync(IFormFile file, string ext)
    {
        var head = new byte[12];
        await using var s = file.OpenReadStream();
        var n = await s.ReadAsync(head);
        if (n < 4) return false;
        return ext switch
        {
            "jpg" => head[0] == 0xFF && head[1] == 0xD8,
            "png" => head[0] == 0x89 && head[1] == 0x50 && head[2] == 0x4E && head[3] == 0x47,
            "gif" => head[0] == 0x47 && head[1] == 0x49 && head[2] == 0x46,
            "webp" => n >= 12 && head[0] == 0x52 && head[1] == 0x49 && head[8] == 0x57 && head[9] == 0x45,
            _ => false,
        };
    }
}
