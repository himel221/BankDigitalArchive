using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Security;
using BankArchive.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BankArchive.Api.Controllers;

public sealed record DepartmentRequest(string? Name, string? Code, string? Head, string? Email, string? Phone, string? Location,
    string? Icon, string? Color, string? Description);
public sealed record CategoryRequest(string? Name, string? CategoryType, string? Icon, string? Color, string? Description);
public sealed record FileTypeRequest(string? Name, string? Icon, string? MimeType, string? Description);

/// <summary>Departments, categories and file types. Folders are managed through FoldersController.</summary>
[Route("api/master-data")]
public sealed class MasterDataController(ArchiveDbContext db, AccessScope scope, AuditService audit) : ApiControllerBase
{
    private const string Module = "Master Data";

    public static readonly string[] Icons =
    {
        "fa-building", "fa-building-columns", "fa-landmark", "fa-briefcase", "fa-users", "fa-scale-balanced", "fa-coins",
        "fa-shield-halved", "fa-server", "fa-tag", "fa-folder-open", "fa-file-lines", "fa-hand-holding-dollar",
        "fa-credit-card", "fa-money-bill-wave", "fa-gavel", "fa-book", "fa-images",
    };

    public static readonly (string Value, string Label)[] Colors =
    {
        ("#1a5c9e", "Corporate Blue"), ("#0f766e", "Teal"), ("#15803d", "Green"), ("#7c3aed", "Purple"), ("#b91c1c", "Red"),
        ("#c2410c", "Orange"), ("#a16207", "Amber"), ("#be185d", "Pink"), ("#334155", "Slate"),
    };

    [HttpGet("summary")]
    [RequirePermission("MDM.DEPARTMENTS.VIEW", "MDM.CATEGORIES.VIEW", "MDM.FILE_TYPES.VIEW", "ARC.FOLDERS.CREATE",
        "ARC.FOLDERS.EDIT", "ARC.FOLDERS.DELETE", Any = true)]
    public async Task<IActionResult> Summary() => Ok(new
    {
        counts = new
        {
            department = await db.Departments.CountAsync(d => d.IsActive),
            category = await db.Categories.CountAsync(c => c.IsActive),
            file_type = await db.FileTypes.CountAsync(t => t.IsActive),
            folder = await scope.Folders().CountAsync(),
        },
        icons = Icons,
        colors = Colors.Select(c => new { value = c.Value, label = c.Label }),
        categoryTypes = CategoryTypes.Labels.Select(c => new { value = c.Key, label = c.Value }),
    });

    // ================================================================== departments
    [HttpGet("departments")]
    [RequirePermission("MDM.DEPARTMENTS.VIEW")]
    public async Task<IActionResult> Departments([FromQuery] string? q) =>
        Ok(await DepartmentQuery(db, q).ToListAsync());

    public static IQueryable<object> DepartmentQuery(ArchiveDbContext db, string? q)
    {
        var query = db.Departments.Where(d => d.IsActive);
        if (!string.IsNullOrWhiteSpace(q)) query = query.Where(d => d.Name.Contains(q.Trim()));
        return query.OrderBy(d => d.Name).Select(d => new
        {
            d.Id, d.Name, d.Code, d.Head, d.Email, d.Phone, d.Location, d.Icon, d.Color, d.Description, d.CreatedAt,
            documents = db.Documents.Count(x => x.DepartmentId == d.Id),
            folders = db.Folders.Count(x => x.DepartmentId == d.Id),
            members = db.Users.Count(x => x.DepartmentId == d.Id),
        });
    }

    [HttpPost("departments")]
    [RequirePermission("MDM.DEPARTMENTS.CREATE")]
    public async Task<IActionResult> CreateDepartment([FromBody] DepartmentRequest r)
    {
        var name = Format.Clean(r.Name, 100);
        if (name == null) return Error("Please enter a department name.");
        var existing = await db.Departments.FirstOrDefaultAsync(d => d.Name == name);
        if (existing is { IsActive: true }) return Error($"Department \"{name}\" already exists.", 409);
        var dept = existing ?? new Department { CreatedById = Me.Id };
        ApplyDepartment(dept, r, name);
        dept.Code ??= name.Length >= 3 ? name[..3].ToUpperInvariant() : name.ToUpperInvariant();
        dept.IsActive = true;
        dept.Status = "ACTIVE";
        if (existing == null) db.Departments.Add(dept);
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.Create, Module, $"Added department \"{dept.Name}\"", "Department", dept.Id, dept.Name);
        return Done($"Department \"{dept.Name}\" added.", new { dept.Id });
    }

    [HttpPut("departments/{id:int}")]
    [RequirePermission("MDM.DEPARTMENTS.EDIT")]
    public async Task<IActionResult> UpdateDepartment(int id, [FromBody] DepartmentRequest r)
    {
        var dept = await db.Departments.FindAsync(id);
        if (dept == null) return NotFound(new { message = "Department not found." });
        var name = Format.Clean(r.Name, 100);
        if (name == null) return Error("Department name cannot be empty.");
        if (await db.Departments.AnyAsync(d => d.Id != id && d.Name == name)) return Error($"Department \"{name}\" already exists.", 409);
        var before = new { dept.Name, dept.Code, dept.Head, dept.Email, dept.Phone, dept.Location, dept.Description };
        ApplyDepartment(dept, r, name);
        var changes = AuditService.Diff(("name", before.Name, dept.Name), ("code", before.Code, dept.Code), ("head", before.Head, dept.Head),
            ("email", before.Email, dept.Email), ("phone", before.Phone, dept.Phone), ("location", before.Location, dept.Location),
            ("description", before.Description, dept.Description));
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.Update, Module, $"Updated department \"{dept.Name}\"", "Department", dept.Id, dept.Name, changes);
        return Done($"Department \"{dept.Name}\" updated.");
    }

    [HttpDelete("departments/{id:int}")]
    [RequirePermission("MDM.DEPARTMENTS.DELETE")]
    public async Task<IActionResult> DeleteDepartment(int id)
    {
        var dept = await db.Departments.FindAsync(id);
        if (dept == null) return NotFound(new { message = "Department not found." });
        var docs = await db.Documents.CountAsync(d => d.DepartmentId == id);
        var folders = await db.Folders.CountAsync(f => f.DepartmentId == id);
        if (docs > 0 || folders > 0)
        {
            await audit.LogAsync(AuditAction.Delete, Module, $"Blocked deletion of non-empty department \"{dept.Name}\"",
                "Department", dept.Id, dept.Name, status: "FAILED");
            return Error($"\"{dept.Name}\" cannot be deleted: it still contains {docs} document(s) and {folders} folder(s). Move or delete them first.", 409);
        }
        await db.Users.Where(u => u.DepartmentId == id).ExecuteUpdateAsync(s => s.SetProperty(u => u.DepartmentId, (int?)null));
        await audit.LogAsync(AuditAction.Delete, Module, $"Deleted department \"{dept.Name}\"", "Department", dept.Id, dept.Name);
        db.Departments.Remove(dept);
        await db.SaveChangesAsync();
        return Done($"Department \"{dept.Name}\" deleted.");
    }

    private static void ApplyDepartment(Department d, DepartmentRequest r, string name)
    {
        d.Name = name;
        d.Code = Format.Clean(r.Code, 20)?.ToUpperInvariant();
        d.Head = Format.Clean(r.Head, 100);
        d.Email = Format.Clean(r.Email, 254);
        d.Phone = Format.Clean(r.Phone, 20);
        d.Location = Format.Clean(r.Location, 200);
        d.Icon = Icons.Contains(r.Icon) ? r.Icon! : "fa-building";
        d.Color = Colors.Any(c => c.Value == r.Color) ? r.Color! : "#1a5c9e";
        d.Description = Format.Clean(r.Description, 1000);
        d.UpdatedAt = DateTime.UtcNow;
    }

    // ================================================================== categories
    [HttpGet("categories")]
    [RequirePermission("MDM.CATEGORIES.VIEW")]
    public async Task<IActionResult> Categories([FromQuery] string? q) => Ok(await CategoryQuery(db, q).ToListAsync());

    public static IQueryable<object> CategoryQuery(ArchiveDbContext db, string? q)
    {
        var query = db.Categories.Where(c => c.IsActive);
        if (!string.IsNullOrWhiteSpace(q)) query = query.Where(c => c.Name.Contains(q.Trim()));
        return query.OrderBy(c => c.Name).Select(c => new
        {
            c.Id, c.Name, c.CategoryType, c.Icon, c.Color, c.Description, c.CreatedAt,
            documents = db.Documents.Count(x => x.CategoryId == c.Id),
        });
    }

    [HttpPost("categories")]
    [RequirePermission("MDM.CATEGORIES.CREATE")]
    public async Task<IActionResult> CreateCategory([FromBody] CategoryRequest r)
    {
        var name = Format.Clean(r.Name, 100);
        if (name == null) return Error("Please enter a category name.");
        var existing = await db.Categories.FirstOrDefaultAsync(c => c.Name == name);
        if (existing is { IsActive: true }) return Error($"Category \"{name}\" already exists.", 409);
        var cat = existing ?? new DocumentCategory { CreatedById = Me.Id };
        ApplyCategory(cat, r, name);
        cat.IsActive = true;
        if (existing == null) db.Categories.Add(cat);
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.Create, Module, $"Added category \"{cat.Name}\"", "DocumentCategory", cat.Id, cat.Name);
        return Done($"Category \"{cat.Name}\" added.", new { cat.Id });
    }

    [HttpPut("categories/{id:int}")]
    [RequirePermission("MDM.CATEGORIES.EDIT")]
    public async Task<IActionResult> UpdateCategory(int id, [FromBody] CategoryRequest r)
    {
        var cat = await db.Categories.FindAsync(id);
        if (cat == null) return NotFound(new { message = "Category not found." });
        var name = Format.Clean(r.Name, 100);
        if (name == null) return Error("Category name cannot be empty.");
        if (await db.Categories.AnyAsync(c => c.Id != id && c.Name == name)) return Error($"Category \"{name}\" already exists.", 409);
        var before = new { cat.Name, cat.CategoryType, cat.Description };
        ApplyCategory(cat, r, name);
        var changes = AuditService.Diff(("name", before.Name, cat.Name), ("type", before.CategoryType, cat.CategoryType),
            ("description", before.Description, cat.Description));
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.Update, Module, $"Updated category \"{cat.Name}\"", "DocumentCategory", cat.Id, cat.Name, changes);
        return Done($"Category \"{cat.Name}\" updated.");
    }

    [HttpDelete("categories/{id:int}")]
    [RequirePermission("MDM.CATEGORIES.DELETE")]
    public async Task<IActionResult> DeleteCategory(int id)
    {
        var cat = await db.Categories.FindAsync(id);
        if (cat == null) return NotFound(new { message = "Category not found." });
        var docs = await db.Documents.CountAsync(d => d.CategoryId == id);
        if (docs > 0)
        {
            await audit.LogAsync(AuditAction.Delete, Module, $"Blocked deletion of category \"{cat.Name}\" in use by {docs} document(s)",
                "DocumentCategory", cat.Id, cat.Name, status: "FAILED");
            return Error($"\"{cat.Name}\" cannot be deleted: {docs} document(s) use this category.", 409);
        }
        await db.Folders.Where(f => f.CategoryId == id).ExecuteUpdateAsync(s => s.SetProperty(f => f.CategoryId, (int?)null));
        await audit.LogAsync(AuditAction.Delete, Module, $"Deleted category \"{cat.Name}\"", "DocumentCategory", cat.Id, cat.Name);
        db.Categories.Remove(cat);
        await db.SaveChangesAsync();
        return Done($"Category \"{cat.Name}\" deleted.");
    }

    private static void ApplyCategory(DocumentCategory c, CategoryRequest r, string name)
    {
        c.Name = name;
        c.CategoryType = r.CategoryType != null && CategoryTypes.Labels.ContainsKey(r.CategoryType) ? r.CategoryType : "OTHER";
        c.Icon = Icons.Contains(r.Icon) ? r.Icon! : "fa-tag";
        c.Color = Colors.Any(x => x.Value == r.Color) ? r.Color! : "#1a5c9e";
        c.Description = Format.Clean(r.Description, 1000);
        c.UpdatedAt = DateTime.UtcNow;
    }

    // ================================================================== file types
    [HttpGet("file-types")]
    [RequirePermission("MDM.FILE_TYPES.VIEW")]
    public async Task<IActionResult> FileTypes([FromQuery] string? q) => Ok(await FileTypeQuery(db, q).ToListAsync());

    public static IQueryable<object> FileTypeQuery(ArchiveDbContext db, string? q)
    {
        var query = db.FileTypes.Where(t => t.IsActive);
        if (!string.IsNullOrWhiteSpace(q)) query = query.Where(t => t.Name.Contains(q.Trim()));
        return query.OrderBy(t => t.Name).Select(t => new
        {
            t.Id, t.Name, t.Extension, t.Icon, t.MimeType, t.Description, t.CreatedAt,
            documents = db.Documents.Count(x => x.FileType == t.Name),
        });
    }

    [HttpPost("file-types")]
    [RequirePermission("MDM.FILE_TYPES.CREATE")]
    public async Task<IActionResult> CreateFileType([FromBody] FileTypeRequest r)
    {
        var name = Format.Clean(r.Name, 50)?.TrimStart('.').ToUpperInvariant();
        if (string.IsNullOrEmpty(name)) return Error("Please enter a file type.");
        var existing = await db.FileTypes.FirstOrDefaultAsync(t => t.Name == name);
        if (existing is { IsActive: true }) return Error($"File type \"{name}\" already exists.", 409);
        var ft = existing ?? new FileType { CreatedById = Me.Id };
        ft.Name = name;
        ft.Extension = name.ToLowerInvariant();
        ft.Icon = string.IsNullOrWhiteSpace(r.Icon) ? "fa-file" : Format.Clean(r.Icon, 50)!;
        ft.MimeType = Format.Clean(r.MimeType, 100);
        ft.Description = Format.Clean(r.Description, 1000);
        ft.IsActive = true;
        if (existing == null) db.FileTypes.Add(ft);
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.Create, Module, $"Added file type \"{name}\"", "FileType", ft.Id, ft.Name);
        return Done($"File type \"{name}\" added.", new { ft.Id });
    }

    [HttpPut("file-types/{id:int}")]
    [RequirePermission("MDM.FILE_TYPES.EDIT")]
    public async Task<IActionResult> UpdateFileType(int id, [FromBody] FileTypeRequest r)
    {
        var ft = await db.FileTypes.FindAsync(id);
        if (ft == null) return NotFound(new { message = "File type not found." });
        var name = Format.Clean(r.Name, 50)?.TrimStart('.').ToUpperInvariant();
        if (string.IsNullOrEmpty(name)) return Error("File type cannot be empty.");
        if (await db.FileTypes.AnyAsync(t => t.Id != id && t.Name == name)) return Error($"File type \"{name}\" already exists.", 409);
        var changes = AuditService.Diff(("name", ft.Name, name), ("icon", ft.Icon, r.Icon), ("description", ft.Description, Format.Clean(r.Description, 1000)));
        ft.Name = name;
        ft.Extension = name.ToLowerInvariant();
        ft.Icon = string.IsNullOrWhiteSpace(r.Icon) ? ft.Icon : Format.Clean(r.Icon, 50)!;
        ft.MimeType = Format.Clean(r.MimeType, 100);
        ft.Description = Format.Clean(r.Description, 1000);
        ft.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.Update, Module, $"Updated file type \"{name}\"", "FileType", ft.Id, ft.Name, changes);
        return Done($"File type \"{name}\" updated.");
    }

    [HttpDelete("file-types/{id:int}")]
    [RequirePermission("MDM.FILE_TYPES.DELETE")]
    public async Task<IActionResult> DeleteFileType(int id)
    {
        var ft = await db.FileTypes.FindAsync(id);
        if (ft == null) return NotFound(new { message = "File type not found." });
        await audit.LogAsync(AuditAction.Delete, Module, $"Deleted file type \"{ft.Name}\"", "FileType", ft.Id, ft.Name);
        db.FileTypes.Remove(ft);
        await db.SaveChangesAsync();
        return Done($"File type \"{ft.Name}\" deleted.");
    }
}
