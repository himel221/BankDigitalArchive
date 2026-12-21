using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace BankArchive.Api.Security;

/// <summary>
/// Runs after the JWT signature is checked. The token is only accepted while its server-side session is alive:
/// not revoked (sign-out, deactivation, forced sign-out, password reset), not expired and not idle too long.
/// Then loads the user and their permissions for this request.
/// </summary>
public static class SessionValidator
{
    public const string ErrorCodeKey = "auth_error_code";
    /// <summary>Requests with this header (notification polling) do not count as user activity.</summary>
    public const string BackgroundHeader = "X-Background-Request";

    public static async Task OnTokenValidated(TokenValidatedContext ctx)
    {
        var http = ctx.HttpContext;
        var sp = http.RequestServices;
        var db = sp.GetRequiredService<ArchiveDbContext>();
        var security = sp.GetRequiredService<IOptions<SecurityOptions>>().Value;

        var sub = ctx.Principal?.FindFirst("sub")?.Value;
        var sid = ctx.Principal?.FindFirst(TokenService.SessionClaim)?.Value;
        if (!int.TryParse(sub, out var userId) || !Guid.TryParse(sid, out var sessionId))
        {
            Fail(ctx, "INVALID_TOKEN", "Invalid token.");
            return;
        }

        var session = await db.UserSessions.Include(s => s.User).ThenInclude(u => u.Department)
            .FirstOrDefaultAsync(s => s.Id == sessionId && s.UserId == userId);
        var now = DateTime.UtcNow;
        if (session == null || session.RevokedAt != null)
        {
            Fail(ctx, "SESSION_ENDED", "Your session has ended. Please sign in again.");
            return;
        }
        if (!session.User.IsActive)
        {
            await RevokeAsync(db, session, "Account inactive");
            Fail(ctx, "ACCOUNT_INACTIVE", "Your account is not active. Please contact your administrator.");
            return;
        }
        if (session.ExpiresAt <= now)
        {
            await RevokeAsync(db, session, "Expired");
            Fail(ctx, "SESSION_EXPIRED", "Your session has expired. Please sign in again.");
            return;
        }
        if (security.IdleTimeoutMinutes > 0 && now - session.LastActivityAt > TimeSpan.FromMinutes(security.IdleTimeoutMinutes))
        {
            await RevokeAsync(db, session, "Idle timeout");
            await sp.GetRequiredService<AuditService>().LogLoginAsync(LoginEvent.SessionTimeout, session.User.UserName,
                session.User, "Idle session expired", session.Id);
            Fail(ctx, "SESSION_TIMEOUT", "Your session expired due to inactivity. Please sign in again.");
            return;
        }

        var background = http.Request.Headers.ContainsKey(BackgroundHeader);
        if (!background && now - session.LastActivityAt > TimeSpan.FromSeconds(20))
        {
            session.LastActivityAt = now;
            await db.SaveChangesAsync();
        }

        var permissions = await sp.GetRequiredService<RbacService>().GetUserPermissionsAsync(session.User);
        ((CurrentUser)sp.GetRequiredService<ICurrentUser>()).Initialize(session.User, session.Id, permissions);
    }

    public static async Task RevokeAsync(ArchiveDbContext db, UserSession session, string reason)
    {
        session.RevokedAt = DateTime.UtcNow;
        session.RevokedReason = reason;
        await db.SaveChangesAsync();
    }

    private static void Fail(TokenValidatedContext ctx, string code, string message)
    {
        ctx.HttpContext.Items[ErrorCodeKey] = (code, message);
        ctx.Fail(message);
    }

    public static async Task OnChallenge(JwtBearerChallengeContext ctx)
    {
        ctx.HandleResponse();
        var (code, message) = ctx.HttpContext.Items.TryGetValue(ErrorCodeKey, out var v) && v is ValueTuple<string, string> t
            ? t
            : ctx.AuthenticateFailure != null
                ? ("SESSION_ENDED", "Your session has ended. Please sign in again.")
                : ("AUTH_REQUIRED", "Authentication required.");
        ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
        await ctx.Response.WriteAsJsonAsync(new { status = "error", code, message });
    }
}
