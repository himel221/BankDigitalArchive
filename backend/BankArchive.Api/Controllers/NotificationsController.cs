using BankArchive.Api.Data;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Security;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BankArchive.Api.Controllers;

[Route("api/notifications")]
[SelfService]
public sealed class NotificationsController(ArchiveDbContext db) : ApiControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List([FromQuery] bool unread = false, [FromQuery] int page = 1, [FromQuery] int pageSize = 25)
    {
        var me = Me.Id;
        var q = db.Notifications.Where(n => n.UserId == me);
        if (unread) q = q.Where(n => !n.IsRead);
        var result = await q.OrderByDescending(n => n.CreatedAt)
            .Select(n => new { n.Id, n.Message, n.Type, n.IsRead, n.Link, n.CreatedAt, n.ReadAt })
            .ToPageAsync(page, pageSize, 25);
        return Ok(new { page = result, unreadCount = await db.Notifications.CountAsync(n => n.UserId == me && !n.IsRead) });
    }

    /// <summary>Bell menu: latest eight and the unread count. Polled with the background header.</summary>
    [HttpGet("recent")]
    public async Task<IActionResult> Recent()
    {
        var me = Me.Id;
        return Ok(new
        {
            items = await db.Notifications.Where(n => n.UserId == me).OrderByDescending(n => n.CreatedAt).Take(8)
                .Select(n => new { n.Id, n.Message, n.Type, n.IsRead, n.Link, n.CreatedAt }).ToListAsync(),
            unreadCount = await db.Notifications.CountAsync(n => n.UserId == me && !n.IsRead),
        });
    }

    [HttpPost("{id:int}/read")]
    public async Task<IActionResult> MarkRead(int id)
    {
        var me = Me.Id;
        await db.Notifications.Where(n => n.Id == id && n.UserId == me && !n.IsRead)
            .ExecuteUpdateAsync(s => s.SetProperty(n => n.IsRead, true).SetProperty(n => n.ReadAt, (DateTime?)DateTime.UtcNow));
        return Ok(new { status = "success", unreadCount = await db.Notifications.CountAsync(n => n.UserId == me && !n.IsRead) });
    }

    [HttpPost("read-all")]
    public async Task<IActionResult> MarkAllRead()
    {
        var me = Me.Id;
        var count = await db.Notifications.Where(n => n.UserId == me && !n.IsRead)
            .ExecuteUpdateAsync(s => s.SetProperty(n => n.IsRead, true).SetProperty(n => n.ReadAt, (DateTime?)DateTime.UtcNow));
        return Done($"{count} notification(s) marked as read.");
    }
}
