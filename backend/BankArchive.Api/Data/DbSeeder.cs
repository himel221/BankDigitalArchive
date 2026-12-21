using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace BankArchive.Api.Data;

/// <summary>
/// Runs at start-up; safe to repeat.
///  1. keeps the Permissions table equal to PermissionRegistry;
///  2. makes sure the System Administrator role holds every permission;
///  3. on an empty database: default roles, master data and the first administrator account.
/// </summary>
public sealed class DbSeeder(ArchiveDbContext db, PasswordService passwords, IOptions<SeedOptions> seedOptions, ILogger<DbSeeder> logger)
{
    private static readonly (string Code, string Name, int Level, string Description, string[] Permissions)[] DefaultRoles =
    {
        ("SUPER_ADMIN", "System Administrator", 100,
            "Unrestricted access to every module, including role and permission management.", Array.Empty<string>()),
        ("ARCHIVE_ADMIN", "Archive Administrator", 90,
            "Administers records, master data, users and roles within its own rights. Cannot manage System Administrators.",
            PermissionRegistry.AllPermissions.Where(c => c != "SEC.ROLES.DELETE").ToArray()),
        ("MANAGER", "Department Manager", 60, "Full document and folder control within the assigned department.",
            new[]
            {
                "ARC.DASHBOARD.VIEW", "ARC.DOCUMENTS.VIEW", "ARC.DOCUMENTS.CREATE", "ARC.DOCUMENTS.EDIT", "ARC.DOCUMENTS.DELETE",
                "ARC.DOCUMENTS.APPROVE", "ARC.DOCUMENTS.EXPORT", "ARC.DOCUMENTS.PRINT", "ARC.FOLDERS.VIEW", "ARC.FOLDERS.CREATE",
                "ARC.FOLDERS.EDIT", "ARC.FOLDERS.DELETE", "ARC.FOLDERS.EXPORT", "ARC.FOLDERS.PRINT", "MDM.DEPARTMENTS.VIEW",
                "MDM.CATEGORIES.VIEW", "MDM.FILE_TYPES.VIEW", "AUD.ACTIVITY_LOG.VIEW",
            }),
        ("AUDITOR", "Compliance Auditor", 50, "Read-only access to all records, users and roles, plus the full audit trail.",
            new[]
            {
                "ARC.DASHBOARD.VIEW", "ARC.DOCUMENTS.VIEW", "ARC.DOCUMENTS.VIEW_ALL", "ARC.DOCUMENTS.EXPORT", "ARC.FOLDERS.VIEW",
                "ARC.FOLDERS.EXPORT", "MDM.DEPARTMENTS.VIEW", "MDM.DEPARTMENTS.EXPORT", "MDM.CATEGORIES.VIEW",
                "MDM.CATEGORIES.EXPORT", "MDM.FILE_TYPES.VIEW", "MDM.FILE_TYPES.EXPORT", "SEC.USERS.VIEW", "SEC.USERS.EXPORT",
                "SEC.ROLES.VIEW", "SEC.ROLES.EXPORT", "AUD.ACTIVITY_LOG.VIEW", "AUD.ACTIVITY_LOG.EXPORT",
                "AUD.ACTIVITY_LOG.PRINT", "AUD.LOGIN_LOG.VIEW", "AUD.LOGIN_LOG.EXPORT", "AUD.LOGIN_LOG.PRINT",
            }),
        ("OFFICER", "Records Officer", 40, "Uploads and retrieves documents within the assigned department.",
            new[]
            {
                "ARC.DASHBOARD.VIEW", "ARC.DOCUMENTS.VIEW", "ARC.DOCUMENTS.CREATE", "ARC.DOCUMENTS.EXPORT",
                "ARC.DOCUMENTS.PRINT", "ARC.FOLDERS.VIEW", "ARC.FOLDERS.CREATE",
            }),
        ("VIEWER", "Read-only User", 10, "Views and downloads documents within the assigned department.",
            new[] { "ARC.DASHBOARD.VIEW", "ARC.DOCUMENTS.VIEW", "ARC.DOCUMENTS.EXPORT", "ARC.FOLDERS.VIEW" }),
    };

    public async Task SeedAsync()
    {
        await SyncPermissionsAsync();
        var seed = seedOptions.Value;
        if (seed.DefaultRoles && !await db.Roles.AnyAsync()) await SeedRolesAsync();
        await CompleteSystemAdminAsync();
        if (seed.MasterData) await SeedMasterDataAsync();
        if (!await db.Users.AnyAsync()) await SeedAdminAsync(seed);
    }

    private async Task SyncPermissionsAsync()
    {
        var existing = await db.Permissions.ToDictionaryAsync(p => p.Code);
        var order = 0;
        foreach (var code in PermissionRegistry.AllPermissions)
        {
            var parts = code.Split('.');
            if (!existing.TryGetValue(code, out var p))
            {
                p = new Permission { Code = code };
                db.Permissions.Add(p);
            }
            p.ModuleCode = parts[0];
            p.Screen = parts[1];
            p.ActionCode = parts[2];
            var label = PermissionRegistry.PermissionLabels[code];
            p.Name = label.Length > 200 ? label[..200] : label;
            p.SortOrder = order++;
            p.IsActive = true;
        }
        foreach (var stale in existing.Values.Where(p => !PermissionRegistry.IsKnown(p.Code))) stale.IsActive = false;
        await db.SaveChangesAsync();
    }

    private async Task SeedRolesAsync()
    {
        var permissions = await db.Permissions.ToDictionaryAsync(p => p.Code);
        foreach (var (code, name, level, description, codes) in DefaultRoles)
        {
            var role = new Role { Code = code, Name = name, Level = level, Description = description, IsSystem = true };
            var granted = code == PermissionRegistry.RoleSuperAdmin ? PermissionRegistry.AllPermissions : PermissionRegistry.Normalize(codes);
            foreach (var c in granted)
                role.RolePermissions.Add(new RolePermission { Permission = permissions[c] });
            db.Roles.Add(role);
        }
        await db.SaveChangesAsync();
        logger.LogInformation("Seeded {Count} default roles", DefaultRoles.Length);
    }

    /// <summary>The System Administrator always holds every permission, including ones added by an update.</summary>
    private async Task CompleteSystemAdminAsync()
    {
        var admin = await db.Roles.FirstOrDefaultAsync(r => r.Code == PermissionRegistry.RoleSuperAdmin);
        if (admin == null) return;
        var held = await db.RolePermissions.Where(rp => rp.RoleId == admin.Id).Select(rp => rp.PermissionId).ToListAsync();
        var missing = await db.Permissions.Where(p => p.IsActive && !held.Contains(p.Id)).ToListAsync();
        foreach (var p in missing) db.RolePermissions.Add(new RolePermission { RoleId = admin.Id, PermissionId = p.Id });
        if (missing.Count > 0) await db.SaveChangesAsync();
    }

    private async Task SeedMasterDataAsync()
    {
        if (!await db.Categories.AnyAsync())
        {
            db.Categories.AddRange(
                new DocumentCategory { Name = "Loan", CategoryType = "LOAN", Icon = "fa-hand-holding-dollar", Color = "#1a5c9e" },
                new DocumentCategory { Name = "Credit", CategoryType = "CREDIT", Icon = "fa-credit-card", Color = "#0f766e" },
                new DocumentCategory { Name = "Human Resources", CategoryType = "HR", Icon = "fa-users", Color = "#7c3aed" },
                new DocumentCategory { Name = "Finance", CategoryType = "FINANCE", Icon = "fa-money-bill-wave", Color = "#15803d" },
                new DocumentCategory { Name = "Legal", CategoryType = "LEGAL", Icon = "fa-gavel", Color = "#b91c1c" },
                new DocumentCategory { Name = "Compliance", CategoryType = "COMPLIANCE", Icon = "fa-shield-halved", Color = "#c2410c" },
                new DocumentCategory { Name = "Operations", CategoryType = "OPERATIONS", Icon = "fa-folder-open", Color = "#334155" });
        }
        if (!await db.FileTypes.AnyAsync())
        {
            (string Name, string Icon)[] types =
            {
                ("PDF", "fa-file-pdf"), ("JPG", "fa-file-image"), ("PNG", "fa-file-image"), ("DOCX", "fa-file-word"),
                ("XLSX", "fa-file-excel"), ("PPTX", "fa-file-powerpoint"), ("MP4", "fa-file-video"), ("MP3", "fa-file-audio"),
                ("TXT", "fa-file-lines"), ("CSV", "fa-file-csv"),
            };
            foreach (var (name, icon) in types)
                db.FileTypes.Add(new FileType { Name = name, Extension = name.ToLowerInvariant(), Icon = icon });
        }
        if (!await db.Departments.AnyAsync())
        {
            db.Departments.AddRange(
                new Department { Name = "Retail Banking", Code = "RTL", Icon = "fa-building-columns", Color = "#1a5c9e" },
                new Department { Name = "Credit & Loans", Code = "CRD", Icon = "fa-coins", Color = "#0f766e" },
                new Department { Name = "Human Resources", Code = "HRD", Icon = "fa-users", Color = "#7c3aed" },
                new Department { Name = "Finance & Accounts", Code = "FIN", Icon = "fa-landmark", Color = "#15803d" },
                new Department { Name = "Legal & Compliance", Code = "LGL", Icon = "fa-scale-balanced", Color = "#b91c1c" });
        }
        await db.SaveChangesAsync();
    }

    private async Task SeedAdminAsync(SeedOptions seed)
    {
        var generated = string.IsNullOrWhiteSpace(seed.AdminPassword);
        var password = generated ? passwords.Generate() : seed.AdminPassword;
        var user = new User
        {
            UserName = seed.AdminUserName, Email = seed.AdminEmail, FirstName = "System", LastName = "Administrator",
            IsActive = true, MustChangePassword = true, ApprovedAt = DateTime.UtcNow, Designation = "System Administrator",
        };
        user.PasswordHash = passwords.Hash(user, password);
        var role = await db.Roles.FirstOrDefaultAsync(r => r.Code == PermissionRegistry.RoleSuperAdmin);
        if (role != null) user.UserRoles.Add(new UserRole { Role = role });
        else user.IsSuperUser = true;
        db.Users.Add(user);
        await db.SaveChangesAsync();
        if (generated)
            logger.LogWarning("First administrator created: user name \"{User}\", temporary password \"{Password}\". " +
                              "It must be changed at first sign-in. This message is shown only once.", user.UserName, password);
        else
            logger.LogInformation("First administrator \"{User}\" created from configuration; password change required at first sign-in.", user.UserName);
    }
}
