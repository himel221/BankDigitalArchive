using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Security;
using BankArchive.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BankArchive.Api.Controllers;

[Route("api/dashboard")]
public sealed class DashboardController(ArchiveDbContext db, AccessScope scope, Clock clock) : ApiControllerBase
{
    [HttpGet]
    [RequirePermission("ARC.DASHBOARD.VIEW")]
    public async Task<IActionResult> Get()
    {
        var docs = scope.Documents();
        var departments = await scope.Departments().OrderBy(d => d.Name).ToListAsync();
        var folders = scope.Folders();

        // --- KPIs (calendar months in the organisation's time zone) ---------------------
        var local = clock.LocalNow;
        var monthStart = clock.ToUtc(new DateTime(local.Year, local.Month, 1));
        var prevLocal = new DateTime(local.Year, local.Month, 1).AddMonths(-1);
        var prevMonthStart = clock.ToUtc(prevLocal);
        var thisMonth = await docs.CountAsync(d => d.UploadedAt >= monthStart);
        var prevMonth = await docs.CountAsync(d => d.UploadedAt >= prevMonthStart && d.UploadedAt < monthStart);
        var total = await docs.CountAsync();
        var storage = await docs.SumAsync(d => (long?)d.SizeBytes) ?? 0;
        var pendingApproval = Me.Has("ARC.DOCUMENTS.APPROVE")
            ? await docs.CountAsync(d => d.Status == DocumentStatus.Pending)
            : (int?)null;

        // --- per department ------------------------------------------------------------
        var deptCounts = await docs.Where(d => d.DepartmentId != null).GroupBy(d => d.DepartmentId!.Value)
            .Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count);
        var folderCounts = await folders.GroupBy(f => f.DepartmentId)
            .Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count);
        var catRows = await docs.Where(d => d.DepartmentId != null)
            .GroupBy(d => new { DepartmentId = d.DepartmentId!.Value, Category = d.Category != null ? d.Category.Name : null })
            .Select(g => new { g.Key.DepartmentId, g.Key.Category, Count = g.Count() }).ToListAsync();
        var max = Math.Max(1, deptCounts.Values.DefaultIfEmpty(0).Max());
        var deptCards = departments.Select(d =>
        {
            var count = deptCounts.GetValueOrDefault(d.Id);
            return new
            {
                d.Id, d.Name, d.Code, d.Icon, d.Color, d.Description,
                documents = count,
                folders = folderCounts.GetValueOrDefault(d.Id),
                pct = (int)Math.Round(count * 100.0 / max),
                categories = catRows.Where(c => c.DepartmentId == d.Id).OrderByDescending(c => c.Count).Take(4)
                    .Select(c => new { name = c.Category ?? "Uncategorized", count = c.Count }),
            };
        });

        var fileTypes = (await docs.GroupBy(d => d.FileType).Select(g => new { Type = g.Key, Count = g.Count() })
                .OrderByDescending(x => x.Count).Take(6).ToListAsync())
            .Select(x => new { type = x.Type ?? "Other", count = x.Count, pct = total == 0 ? 0 : (int)Math.Round(x.Count * 100.0 / total) });

        var statusRows = (await docs.GroupBy(d => d.Status).Select(g => new { g.Key, Count = g.Count() }).ToListAsync())
            .Select(x => new { status = x.Key, label = DocumentStatus.Label(x.Key), count = x.Count });

        var recentUploads = await docs.OrderByDescending(d => d.UploadedAt).Take(6)
            .Select(DocumentsController.ListProjection).ToListAsync();

        // --- activity feed ---------------------------------------------------------------
        var canSeeLog = Me.Has("AUD.ACTIVITY_LOG.VIEW");
        var me = Me.Id;
        var activity = await (canSeeLog
                ? db.AuditLogs.Where(l => l.Action != AuditAction.AccessDenied)
                : db.AuditLogs.Where(l => l.UserId == me))
            .OrderByDescending(l => l.CreatedAt).Take(8)
            .Select(l => new { l.Id, l.UserName, l.Action, l.Module, l.Description, l.CreatedAt }).ToListAsync();

        object? security = null;
        if (Me.Has("AUD.LOGIN_LOG.VIEW"))
        {
            var since = DateTime.UtcNow.AddHours(-24);
            var recent = db.LoginLogs.Where(l => l.CreatedAt >= since);
            security = new
            {
                logins = await recent.CountAsync(l => l.Event == LoginEvent.Success),
                failed = await recent.CountAsync(l => l.Event == LoginEvent.Failed),
                lockouts = await recent.CountAsync(l => l.Event == LoginEvent.LockedOut),
                activeSessions = await db.UserSessions.CountAsync(s => s.RevokedAt == null && s.ExpiresAt > DateTime.UtcNow),
            };
        }

        var categories = await docs.Where(d => d.Category != null).Select(d => d.Category!.Name).Distinct().OrderBy(n => n).ToListAsync();

        return Ok(new
        {
            kpis = new
            {
                totalDocuments = total,
                thisMonth,
                growth = prevMonth == 0 ? (thisMonth == 0 ? (int?)null : 100) : (int)Math.Round((thisMonth - prevMonth) * 100.0 / prevMonth),
                departments = departments.Count,
                folders = await folders.CountAsync(),
                storageBytes = storage,
                storage = Format.Size(storage),
                pendingApproval,
            },
            departments = deptCards,
            fileTypes,
            statuses = statusRows,
            categories,
            recentUploads,
            activity,
            activityScope = canSeeLog ? "all" : "mine",
            security,
            scopeNotice = scope.Notice(),
        });
    }
}
