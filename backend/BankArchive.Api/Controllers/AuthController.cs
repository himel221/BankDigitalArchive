using System.Net.Mail;
using System.Text.RegularExpressions;
using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Security;
using BankArchive.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace BankArchive.Api.Controllers;

public sealed record LoginRequest(string? UserName, string? Password, bool Remember);

public sealed record RegisterRequest(string? UserName, string? Email, string? FirstName, string? LastName,
    string? EmployeeId, string? Designation, string? Password, string? ConfirmPassword, bool AgreeTerms);

[Route("api/auth")]
public sealed class AuthController(
    ArchiveDbContext db,
    PasswordService passwords,
    TokenService tokens,
    AuditService audit,
    RbacService rbac,
    Notifier notifier,
    AccessScope scope,
    IOptions<ArchiveOptions> archive,
    IOptions<SecurityOptions> security) : ApiControllerBase
{
    /// <summary>Public settings for the sign-in pages.</summary>
    [HttpGet("config")]
    [AllowAnonymous]
    public IActionResult Config() => Ok(new
    {
        brandName = archive.Value.BrandName,
        orgName = archive.Value.OrgName,
        version = archive.Value.Version,
        allowRegistration = archive.Value.AllowSelfRegistration,
        lockoutThreshold = security.Value.LockoutThreshold,
        lockoutMinutes = security.Value.LockoutMinutes,
        idleTimeoutMinutes = security.Value.IdleTimeoutMinutes,
        passwordPolicy = passwords.PolicyText,
    });

    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> Login([FromBody] LoginRequest request)
    {
        var userName = (request.UserName ?? "").Trim();
        var password = request.Password ?? "";
        if (userName.Length == 0 || password.Length == 0) return Error("Please enter both username and password.");

        // Brute-force protection: refuse to even check the password while locked.
        var existing = await db.Users.Include(u => u.Department).FirstOrDefaultAsync(u => u.UserName == userName);
        if (await audit.IsLockedOutAsync(db, userName))
        {
            var minutes = await audit.LockoutRemainingMinutesAsync(db, userName);
            await audit.LogLoginAsync(LoginEvent.LockedOut, userName, existing, "Attempt during lockout period");
            return Error("This account is temporarily locked due to repeated failed sign-in attempts. " +
                         $"Try again in about {minutes} minute(s) or contact your administrator.", 403);
        }

        var (ok, needsRehash) = existing != null ? passwords.Verify(existing, password) : (false, false);

        // Distinguish deactivated / pending accounts (only when the password is correct).
        if (existing != null && ok && !existing.IsActive)
        {
            var pending = existing.ApprovedAt == null;
            await audit.LogLoginAsync(LoginEvent.Inactive, existing.UserName, existing,
                pending ? "Pending administrator approval" : "Account deactivated");
            return Error(pending ? "Your account is awaiting administrator approval."
                : "Your account has been deactivated. Please contact your administrator.", 403);
        }

        if (existing == null || !ok)
        {
            await audit.LogLoginAsync(LoginEvent.Failed, userName, existing, existing != null ? "Invalid credentials" : "Unknown username");
            var failures = await audit.RecentFailuresAsync(db, userName);
            if (existing != null && failures == audit.LockoutThreshold)
            {
                await audit.LogLoginAsync(LoginEvent.LockedOut, userName, existing,
                    $"{audit.LockoutThreshold} failed attempts - locked for {audit.LockoutMinutes} minutes");
                await notifier.NotifyAsync(existing.Id,
                    $"Security alert: your account was temporarily locked after {audit.LockoutThreshold} failed sign-in attempts " +
                    $"from IP {audit.ClientIp() ?? "unknown"}.", NotificationType.Warning, "/account?tab=security");
            }
            var remaining = audit.LockoutThreshold - failures;
            var message = "Invalid username or password.";
            if (existing != null && remaining is > 0 and <= 2)
                message += $" {remaining} attempt(s) remaining before the account is temporarily locked.";
            return Error(message, 401);
        }

        var user = existing;
        if (needsRehash) user.PasswordHash = passwords.Hash(user, password);
        user.LastLogin = DateTime.UtcNow;
        var (browser, os, device) = UserAgentParser.Parse(audit.UserAgent());
        var session = new UserSession
        {
            UserId = user.Id,
            ExpiresAt = DateTime.UtcNow.AddHours(Math.Max(1, security.Value.SessionHours)),
            IpAddress = audit.ClientIp(),
            UserAgent = audit.UserAgent(),
            Browser = browser,
            Os = os,
            Device = device,
            Persistent = request.Remember,
        };
        db.UserSessions.Add(session);
        await db.SaveChangesAsync();
        await audit.LogLoginAsync(LoginEvent.Success, user.UserName, user, null, session.Id);

        var permissions = await rbac.GetUserPermissionsAsync(user);
        ((CurrentUser)Me).Initialize(user, session.Id, permissions);
        return Ok(new
        {
            token = tokens.Issue(user, session),
            expiresAt = session.ExpiresAt,
            persistent = request.Remember,
            me = await BuildMeAsync(user, permissions),
        });
    }

    [HttpPost("logout")]
    [SelfService]
    [AllowDuringPasswordChange]
    public async Task<IActionResult> Logout()
    {
        var sessionId = Me.SessionId;
        var session = await db.UserSessions.FirstOrDefaultAsync(s => s.Id == sessionId);
        if (session != null && session.RevokedAt == null)
            await SessionValidator.RevokeAsync(db, session, "Signed out");
        await audit.LogLoginAsync(LoginEvent.Logout, Me.User.UserName, Me.User, null, Me.SessionId);
        return Done("You have been signed out securely.");
    }

    /// <summary>The signed-in user, their effective permissions and what the menu should show.</summary>
    [HttpGet("me")]
    [SelfService]
    [AllowDuringPasswordChange]
    public async Task<IActionResult> GetMe() => Ok(await BuildMeAsync(Me.User, Me.Permissions));

    [HttpPost("register")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> Register([FromBody] RegisterRequest r)
    {
        if (!archive.Value.AllowSelfRegistration)
            return Error("Self-registration is disabled. Please contact your system administrator.", 403);

        var userName = (r.UserName ?? "").Trim();
        var email = (r.Email ?? "").Trim();
        var firstName = (r.FirstName ?? "").Trim();
        var errors = new List<string>();
        if (firstName.Length == 0) errors.Add("First name is required.");
        if (userName.Length < 3) errors.Add("Username must be at least 3 characters.");
        else if (!Regex.IsMatch(userName, @"^[A-Za-z0-9._-]{3,150}$"))
            errors.Add("Username may contain only letters, numbers, dots, hyphens and underscores.");
        else if (await db.Users.AnyAsync(u => u.UserName == userName)) errors.Add("That username is already taken.");
        if (!IsEmail(email)) errors.Add("Please enter a valid email address.");
        else if (await db.Users.AnyAsync(u => u.Email == email)) errors.Add("That email address is already registered.");
        if (r.Password != r.ConfirmPassword) errors.Add("Passwords do not match.");
        else errors.AddRange(passwords.Validate(r.Password ?? "", userName, email, firstName));
        if (!r.AgreeTerms) errors.Add("You must accept the acceptable-use policy.");
        if (errors.Count > 0) return Errors(errors);

        var requiresApproval = archive.Value.RegistrationRequiresApproval;
        var user = new User
        {
            UserName = userName, Email = email, FirstName = firstName, LastName = Format.Clean(r.LastName, 150) ?? "",
            EmployeeId = Format.Clean(r.EmployeeId, 30), Designation = Format.Clean(r.Designation, 100),
            IsActive = !requiresApproval, ApprovedAt = requiresApproval ? null : DateTime.UtcNow,
        };
        user.PasswordHash = passwords.Hash(user, r.Password!);
        var viewer = await db.Roles.FirstOrDefaultAsync(x => x.Code == PermissionRegistry.DefaultSignupRole);
        if (viewer != null) user.UserRoles.Add(new UserRole { Role = viewer });
        db.Users.Add(user);
        await db.SaveChangesAsync();

        await audit.LogAsync(AuditAction.Create, "Users",
            $"Self-registration by {user.UserName}" + (requiresApproval ? " (pending approval)" : ""),
            "User", user.Id, user.UserName, user: user);
        if (requiresApproval)
        {
            await notifier.NotifyHoldersAsync("SEC.USERS.APPROVE",
                $"New account request from {user.DisplayName} awaits approval.", NotificationType.Info, "/users?status=pending");
            return Done("Your account request has been submitted. You can sign in once an administrator approves it.");
        }
        return Done("Account created successfully. Please sign in.");
    }

    // ------------------------------------------------------------------------
    private async Task<object> BuildMeAsync(User user, IReadOnlySet<string> permissions)
    {
        var now = DateTime.UtcNow;
        var roles = await db.UserRoles.Where(ur => ur.UserId == user.Id)
            .Select(ur => new { ur.Role.Id, ur.Role.Name, ur.Role.Code, ur.Role.IsActive, ur.ExpiresAt })
            .ToListAsync();
        var unread = await db.Notifications.CountAsync(n => n.UserId == user.Id && !n.IsRead);
        var dept = user.DepartmentId == null ? null : await db.Departments.Where(d => d.Id == user.DepartmentId)
            .Select(d => new { d.Id, d.Name, d.Code }).FirstOrDefaultAsync();
        return new
        {
            id = user.Id,
            userName = user.UserName,
            email = user.Email,
            firstName = user.FirstName,
            lastName = user.LastName,
            displayName = user.DisplayName,
            designation = user.Designation,
            employeeId = user.EmployeeId,
            phone = user.Phone,
            avatarUrl = AvatarUrl(user.AvatarPath),
            isSuperUser = user.IsSuperUser,
            mustChangePassword = user.MustChangePassword,
            department = dept,
            roles = roles.Select(r => new
            {
                r.Id, r.Name, r.Code,
                active = r.IsActive && (r.ExpiresAt == null || r.ExpiresAt > now),
                expiresAt = r.ExpiresAt,
            }),
            roleNames = user.IsSuperUser ? "Superuser"
                : string.Join(", ", roles.Where(r => r.IsActive && (r.ExpiresAt == null || r.ExpiresAt > now)).Select(r => r.Name)),
            permissions = PermissionRegistry.AllPermissions.Where(permissions.Contains),
            menu = PermissionRegistry.VisibleScreens(permissions).Select(s => s.Key),
            scopeNotice = Me.IsAuthenticated ? scope.Notice() : null,
            unreadNotifications = unread,
            lastLogin = user.LastLogin,
        };
    }

    public static string? AvatarUrl(string? path) => string.IsNullOrEmpty(path) ? null : $"/media/avatars/{path}";

    public static bool IsEmail(string value)
    {
        if (string.IsNullOrWhiteSpace(value) || value.Length > 254) return false;
        try { return new MailAddress(value).Address == value && value.Contains('.'); }
        catch (FormatException) { return false; }
    }
}
