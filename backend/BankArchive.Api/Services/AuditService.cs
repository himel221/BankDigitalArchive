using System.Text.Json;
using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace BankArchive.Api.Services;

/// <summary>
/// Activity log, login log and brute-force lockout.
/// Entries are written through their own DbContext, so a log entry never saves (or is lost with) the half-finished
/// changes of the request, and a logging failure never breaks the request.
/// </summary>
public sealed class AuditService(
    IServiceScopeFactory scopes,
    IHttpContextAccessor httpAccessor,
    ICurrentUser current,
    IOptions<ArchiveOptions> archiveOptions,
    IOptions<SecurityOptions> securityOptions,
    ILogger<AuditService> logger)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public string? ClientIp()
    {
        var http = httpAccessor.HttpContext;
        if (http == null) return null;
        if (archiveOptions.Value.TrustForwardedFor)
        {
            var forwarded = http.Request.Headers["X-Forwarded-For"].ToString();
            if (!string.IsNullOrWhiteSpace(forwarded)) return forwarded.Split(',')[0].Trim();
        }
        return http.Connection.RemoteIpAddress?.ToString();
    }

    public string UserAgent()
    {
        var ua = httpAccessor.HttpContext?.Request.Headers.UserAgent.ToString() ?? "";
        return ua.Length > 500 ? ua[..500] : ua;
    }

    // ------------------------------------------------------------- activity log
    public async Task LogAsync(string action, string module, string description,
        string? entityName = null, int? entityId = null, string? entityLabel = null,
        object? changes = null, string status = "SUCCESS", User? user = null)
    {
        try
        {
            user ??= current.IsAuthenticated ? current.User : null;
            var http = httpAccessor.HttpContext;
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<ArchiveDbContext>();
            db.AuditLogs.Add(new AuditLog
            {
                UserId = user?.Id,
                UserName = user?.UserName ?? "",
                Action = action,
                Module = Trim(module, 50)!,
                EntityName = entityName,
                EntityId = entityId,
                EntityLabel = Trim(entityLabel, 255),
                Description = Trim(description, 2000),
                ChangesJson = changes == null ? null : JsonSerializer.Serialize(changes, Json),
                Status = status,
                IpAddress = ClientIp(),
                UserAgent = UserAgent(),
                RequestMethod = http?.Request.Method,
                RequestPath = Trim(http?.Request.Path.Value, 500),
            });
            await db.SaveChangesAsync();
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to write activity log entry");
        }
    }

    /// <summary>{ field: [old, new] } for the values that change; used for UPDATE entries.</summary>
    public static Dictionary<string, string?[]> Diff(params (string Field, object? Old, object? New)[] values)
    {
        var changes = new Dictionary<string, string?[]>();
        foreach (var (field, oldValue, newValue) in values)
        {
            var o = oldValue?.ToString();
            var n = newValue?.ToString();
            if (o != n) changes[field] = new[] { o, n };
        }
        return changes;
    }

    // ---------------------------------------------------------------- login log
    public async Task LogLoginAsync(string loginEvent, string userName, User? user = null, string? reason = null, Guid? sessionId = null)
    {
        try
        {
            var ua = UserAgent();
            var (browser, os, device) = UserAgentParser.Parse(ua);
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<ArchiveDbContext>();
            db.LoginLogs.Add(new LoginLog
            {
                UserId = user?.Id,
                UserName = Trim(userName, 150) ?? "",
                Event = loginEvent,
                Reason = Trim(reason, 255),
                IpAddress = ClientIp(),
                UserAgent = ua,
                Browser = browser,
                Os = os,
                Device = device,
                SessionId = sessionId,
            });
            await db.SaveChangesAsync();
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to write login log entry");
        }
    }

    // ---------------------------------------------------------------- lockout
    public int LockoutThreshold => securityOptions.Value.LockoutThreshold;
    public int LockoutMinutes => securityOptions.Value.LockoutMinutes;

    /// <summary>Failed attempts for <paramref name="userName"/> since the last success, within the lockout window.</summary>
    public async Task<int> RecentFailuresAsync(ArchiveDbContext db, string userName)
    {
        var windowStart = DateTime.UtcNow.AddMinutes(-LockoutMinutes);
        var lastSuccess = await db.LoginLogs
            .Where(l => l.UserName == userName && l.Event == LoginEvent.Success && l.CreatedAt >= windowStart)
            .OrderByDescending(l => l.CreatedAt).Select(l => (DateTime?)l.CreatedAt).FirstOrDefaultAsync();
        var since = lastSuccess.HasValue && lastSuccess.Value > windowStart ? lastSuccess.Value : windowStart;
        return await db.LoginLogs.CountAsync(l => l.UserName == userName && l.Event == LoginEvent.Failed && l.CreatedAt > since);
    }

    public async Task<bool> IsLockedOutAsync(ArchiveDbContext db, string userName) =>
        !string.IsNullOrEmpty(userName) && await RecentFailuresAsync(db, userName) >= LockoutThreshold;

    public async Task<int> LockoutRemainingMinutesAsync(ArchiveDbContext db, string userName)
    {
        var windowStart = DateTime.UtcNow.AddMinutes(-LockoutMinutes);
        var failures = await db.LoginLogs
            .Where(l => l.UserName == userName && l.Event == LoginEvent.Failed && l.CreatedAt >= windowStart)
            .OrderByDescending(l => l.CreatedAt).Select(l => l.CreatedAt).Take(LockoutThreshold).ToListAsync();
        if (failures.Count < LockoutThreshold) return 0;
        var unlockAt = failures[^1].AddMinutes(LockoutMinutes);
        return Math.Max(1, (int)((unlockAt - DateTime.UtcNow).TotalMinutes) + 1);
    }

    private static string? Trim(string? value, int max) => value == null ? null : value.Length > max ? value[..max] : value;
}
