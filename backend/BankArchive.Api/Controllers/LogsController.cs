using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Security;
using BankArchive.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BankArchive.Api.Controllers;

public sealed class ActivityQuery
{
    public string? Q { get; set; }
    public int? User { get; set; }
    public string? Action { get; set; }
    public string? Module { get; set; }
    public string? Status { get; set; }
    public string? DateFrom { get; set; }
    public string? DateTo { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 30;
}

/// <summary>Bulk delete: either the listed ids, or every entry matching the filters in the query string (All = true).</summary>
public sealed record BulkDeleteRequest(List<long>? Ids, bool All);

public sealed class LoginQuery
{
    public string? Q { get; set; }
    public string? Event { get; set; }
    public string? Result { get; set; }
    public string? DateFrom { get; set; }
    public string? DateTo { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 30;
}

[Route("api/logs")]
public sealed class LogsController(ArchiveDbContext db, Clock clock, AuditService audit) : ApiControllerBase
{
    /// <summary>Activity log rows the user may see. Department-scoped viewers see activity of their department's users.</summary>
    public static IQueryable<AuditLog> ActivityQueryable(ArchiveDbContext db, ICurrentUser me, ActivityQuery f, Clock clock)
    {
        IQueryable<AuditLog> q = db.AuditLogs;
        if (!me.Has("ARC.DOCUMENTS.VIEW_ALL"))
        {
            var dept = me.DepartmentId;
            var myId = me.Id;
            q = dept != null ? q.Where(l => l.User != null && l.User.DepartmentId == dept) : q.Where(l => l.UserId == myId);
        }
        var text = f.Q?.Trim();
        if (!string.IsNullOrEmpty(text))
            q = q.Where(l => (l.Description != null && l.Description.Contains(text)) || (l.EntityLabel != null && l.EntityLabel.Contains(text))
                             || l.UserName.Contains(text) || (l.IpAddress != null && l.IpAddress.Contains(text)));
        if (f.User != null) q = q.Where(l => l.UserId == f.User);
        if (!string.IsNullOrWhiteSpace(f.Action)) q = q.Where(l => l.Action == f.Action);
        if (!string.IsNullOrWhiteSpace(f.Module)) q = q.Where(l => l.Module == f.Module);
        if (!string.IsNullOrWhiteSpace(f.Status)) q = q.Where(l => l.Status == f.Status);
        var (from, to) = Range(f.DateFrom, f.DateTo, clock);
        if (from != null) q = q.Where(l => l.CreatedAt >= from);
        if (to != null) q = q.Where(l => l.CreatedAt < to);
        return q.OrderByDescending(l => l.CreatedAt);
    }

    public static IQueryable<LoginLog> LoginQueryable(ArchiveDbContext db, LoginQuery f, Clock clock)
    {
        IQueryable<LoginLog> q = db.LoginLogs;
        var text = f.Q?.Trim();
        if (!string.IsNullOrEmpty(text))
            q = q.Where(l => l.UserName.Contains(text) || (l.IpAddress != null && l.IpAddress.Contains(text))
                             || (l.Browser != null && l.Browser.Contains(text)) || (l.Reason != null && l.Reason.Contains(text)));
        if (!string.IsNullOrWhiteSpace(f.Event)) q = q.Where(l => l.Event == f.Event);
        if (f.Result == "failed") q = q.Where(l => l.Event == LoginEvent.Failed || l.Event == LoginEvent.LockedOut || l.Event == LoginEvent.Inactive);
        else if (f.Result == "success") q = q.Where(l => l.Event == LoginEvent.Success);
        var (from, to) = Range(f.DateFrom, f.DateTo, clock);
        if (from != null) q = q.Where(l => l.CreatedAt >= from);
        if (to != null) q = q.Where(l => l.CreatedAt < to);
        return q.OrderByDescending(l => l.CreatedAt);
    }

    private static (DateTime? From, DateTime? To) Range(string? from, string? to, Clock clock)
    {
        var f = Format.ParseDate(from);
        var t = Format.ParseDate(to);
        return (f == null ? (DateTime?)null : clock.DayStartUtc(f.Value), t == null ? (DateTime?)null : clock.DayStartUtc(t.Value.AddDays(1)));
    }

    [HttpGet("activity")]
    [RequirePermission("AUD.ACTIVITY_LOG.VIEW")]
    public async Task<IActionResult> Activity([FromQuery] ActivityQuery query)
    {
        var page = await ActivityQueryable(db, Me, query, clock)
            .Select(l => new
            {
                l.Id, l.UserId, l.UserName, l.Action, l.Module, l.EntityName, l.EntityId, l.EntityLabel, l.Description,
                l.ChangesJson, l.Status, l.IpAddress, l.UserAgent, l.RequestMethod, l.RequestPath, l.CreatedAt,
            })
            .ToPageAsync(query.Page, query.PageSize, 30);
        var since = DateTime.UtcNow.AddHours(-24);
        var recent = db.AuditLogs.Where(l => l.CreatedAt >= since);
        return Ok(new
        {
            page,
            stats = new
            {
                today = await recent.CountAsync(),
                uploads = await recent.CountAsync(l => l.Action == AuditAction.Upload),
                downloads = await recent.CountAsync(l => l.Action == AuditAction.Download),
                denied = await recent.CountAsync(l => l.Action == AuditAction.AccessDenied),
            },
            actions = AuditAction.Labels.Select(a => new { value = a.Key, label = a.Value }),
            modules = await db.AuditLogs.Where(l => l.Module != "").Select(l => l.Module).Distinct().OrderBy(m => m).ToListAsync(),
            users = await db.Users.Where(u => db.AuditLogs.Any(l => l.UserId == u.Id)).OrderBy(u => u.UserName)
                .Select(u => new { u.Id, u.UserName }).ToListAsync(),
        });
    }

    /// <summary>Deletes one activity log entry the user is allowed to see. The deletion itself is recorded.</summary>
    [HttpDelete("activity/{id:long}")]
    [RequirePermission("AUD.ACTIVITY_LOG.DELETE")]
    public async Task<IActionResult> DeleteActivity(long id)
    {
        var entry = await ActivityQueryable(db, Me, new ActivityQuery(), clock).FirstOrDefaultAsync(l => l.Id == id);
        if (entry == null) return NotFound(new { message = "Log entry not found." });
        await audit.LogAsync(AuditAction.Delete, "Activity log",
            $"Deleted activity log entry #{entry.Id} ({entry.Action}, {entry.UserName}, {entry.CreatedAt:yyyy-MM-dd HH:mm} UTC)",
            "AuditLog", null, $"#{entry.Id}");
        db.AuditLogs.Remove(entry);
        await db.SaveChangesAsync();
        return Done("Activity log entry deleted.");
    }

    /// <summary>Deletes one login log entry. The deletion itself is recorded in the activity log.</summary>
    [HttpDelete("login/{id:long}")]
    [RequirePermission("AUD.LOGIN_LOG.DELETE")]
    public async Task<IActionResult> DeleteLogin(long id)
    {
        var entry = await db.LoginLogs.FirstOrDefaultAsync(l => l.Id == id);
        if (entry == null) return NotFound(new { message = "Log entry not found." });
        await audit.LogAsync(AuditAction.Delete, "Login log",
            $"Deleted login log entry #{entry.Id} ({entry.Event}, {entry.UserName}, {entry.CreatedAt:yyyy-MM-dd HH:mm} UTC)",
            "LoginLog", null, $"#{entry.Id}");
        db.LoginLogs.Remove(entry);
        await db.SaveChangesAsync();
        return Done("Login log entry deleted.");
    }

    [HttpPost("activity/bulk-delete")]
    [RequirePermission("AUD.ACTIVITY_LOG.DELETE")]
    public async Task<IActionResult> BulkDeleteActivity([FromBody] BulkDeleteRequest r, [FromQuery] ActivityQuery query)
    {
        // Only rows the user may see; "all" follows the page's filters, otherwise just the ticked rows.
        var visible = ActivityQueryable(db, Me, r.All ? query : new ActivityQuery(), clock);
        if (!r.All)
        {
            var ids = (r.Ids ?? new List<long>()).Distinct().ToList();
            if (ids.Count == 0) return Error("Select at least one entry.");
            visible = visible.Where(l => ids.Contains(l.Id));
        }
        var targetIds = visible.Select(l => l.Id);
        var deleted = await db.AuditLogs.Where(l => targetIds.Contains(l.Id)).ExecuteDeleteAsync();
        // Recorded after the delete so the record of the deletion itself is never removed with the batch.
        await audit.LogAsync(AuditAction.Delete, "Activity log", $"Deleted {deleted} activity log entr{(deleted == 1 ? "y" : "ies")}"
            + (r.All ? " (all matching the current filters)" : " (selected)"));
        return Done($"{deleted} activity log entr{(deleted == 1 ? "y" : "ies")} deleted.", new { deleted });
    }

    [HttpPost("login/bulk-delete")]
    [RequirePermission("AUD.LOGIN_LOG.DELETE")]
    public async Task<IActionResult> BulkDeleteLogin([FromBody] BulkDeleteRequest r, [FromQuery] LoginQuery query)
    {
        var visible = LoginQueryable(db, r.All ? query : new LoginQuery(), clock);
        if (!r.All)
        {
            var ids = (r.Ids ?? new List<long>()).Distinct().ToList();
            if (ids.Count == 0) return Error("Select at least one entry.");
            visible = visible.Where(l => ids.Contains(l.Id));
        }
        var targetIds = visible.Select(l => l.Id);
        var deleted = await db.LoginLogs.Where(l => targetIds.Contains(l.Id)).ExecuteDeleteAsync();
        await audit.LogAsync(AuditAction.Delete, "Login log", $"Deleted {deleted} login log entr{(deleted == 1 ? "y" : "ies")}"
            + (r.All ? " (all matching the current filters)" : " (selected)"));
        return Done($"{deleted} login log entr{(deleted == 1 ? "y" : "ies")} deleted.", new { deleted });
    }

    [HttpGet("login")]
    [RequirePermission("AUD.LOGIN_LOG.VIEW")]
    public async Task<IActionResult> Login([FromQuery] LoginQuery query)
    {
        var page = await LoginQueryable(db, query, clock)
            .Select(l => new { l.Id, l.UserId, l.UserName, l.Event, l.Reason, l.IpAddress, l.Browser, l.Os, l.Device, l.UserAgent, l.CreatedAt })
            .ToPageAsync(query.Page, query.PageSize, 30);
        var since = DateTime.UtcNow.AddHours(-24);
        var recent = db.LoginLogs.Where(l => l.CreatedAt >= since);
        return Ok(new
        {
            page,
            stats = new
            {
                success = await recent.CountAsync(l => l.Event == LoginEvent.Success),
                failed = await recent.CountAsync(l => l.Event == LoginEvent.Failed),
                locked = await recent.CountAsync(l => l.Event == LoginEvent.LockedOut),
                uniqueUsers = await recent.Where(l => l.Event == LoginEvent.Success && l.UserId != null).Select(l => l.UserId).Distinct().CountAsync(),
            },
            suspiciousIps = await recent.Where(l => l.Event == LoginEvent.Failed && l.IpAddress != null)
                .GroupBy(l => l.IpAddress).Select(g => new { ip = g.Key, count = g.Count() })
                .Where(x => x.count >= 3).OrderByDescending(x => x.count).Take(5).ToListAsync(),
            events = LoginEvent.Labels.Select(e => new { value = e.Key, label = e.Value }),
        });
    }
}
