using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using BankArchive.Api.Security;
using Microsoft.EntityFrameworkCore;

namespace BankArchive.Api.Services;

public sealed class Notifier(ArchiveDbContext db, RbacService rbac)
{
    /// <summary>Adds a notification; saved with the caller's next SaveChanges unless <paramref name="save"/> is true.</summary>
    public async Task NotifyAsync(int userId, string message, string type = NotificationType.Info, string? link = null, bool save = true)
    {
        db.Notifications.Add(new Notification
        {
            UserId = userId, Message = message.Length > 1000 ? message[..1000] : message, Type = type, Link = link,
        });
        if (save) await db.SaveChangesAsync();
    }

    /// <summary>Notifies every active user holding <paramref name="permission"/>.</summary>
    public async Task NotifyHoldersAsync(string permission, string message, string type = NotificationType.Info, string? link = null)
    {
        foreach (var user in await db.Users.Where(u => u.IsActive).ToListAsync())
        {
            var perms = await rbac.GetUserPermissionsAsync(user);
            if (perms.Contains(permission)) await NotifyAsync(user.Id, message, type, link, save: false);
        }
        await db.SaveChangesAsync();
    }
}
