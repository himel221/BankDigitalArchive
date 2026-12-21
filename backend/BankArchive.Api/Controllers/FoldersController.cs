using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Security;
using BankArchive.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BankArchive.Api.Controllers;

public sealed record FolderRequest(string? Name, int? DepartmentId, int? CategoryId, int? ParentFolderId, string? Description);

[Route("api/folders")]
public sealed class FoldersController(ArchiveDbContext db, AccessScope scope, AuditService audit) : ApiControllerBase
{
    public static IQueryable<Folder> Filter(IQueryable<Folder> q, int? department, string? search)
    {
        if (department != null) q = q.Where(f => f.DepartmentId == department);
        var s = search?.Trim();
        if (!string.IsNullOrEmpty(s))
            q = q.Where(f => f.Name.Contains(s) || (f.Description != null && f.Description.Contains(s)) || f.Department.Name.Contains(s));
        return q;
    }

    [HttpGet]
    [RequirePermission("ARC.FOLDERS.VIEW")]
    public async Task<IActionResult> List([FromQuery] int? department, [FromQuery] string? search,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 24, [FromQuery] bool topLevel = false)
    {
        var docs = scope.Documents();
        var filtered = Filter(scope.Folders(), department, search);
        if (topLevel) filtered = filtered.Where(f => f.ParentFolderId == null);
        var result = await filtered
            .OrderBy(f => f.Department.Name).ThenBy(f => f.Name)
            .Select(f => new
            {
                f.Id, f.Name, f.Description, f.Icon, f.Color, f.DepartmentId, f.CategoryId, f.ParentFolderId, f.CreatedAt,
                department = f.Department.Name, departmentColor = f.Department.Color,
                parent = f.ParentFolder != null ? f.ParentFolder.Name : null,
                category = f.Category != null ? f.Category.Name : null,
                documents = docs.Count(d => d.FolderId == f.Id),
                subfolders = f.SubFolders.Count(s => s.IsActive),
            })
            .ToPageAsync(page, pageSize, 24);
        return Ok(new { page = result, scopeNotice = scope.Notice() });
    }

    [HttpGet("{id:int}")]
    [RequirePermission("ARC.FOLDERS.VIEW", "ARC.DOCUMENTS.VIEW")]
    public async Task<IActionResult> Get(int id)
    {
        var folder = await scope.Folders().Include(f => f.Department).Include(f => f.Category).Include(f => f.CreatedBy)
            .FirstOrDefaultAsync(f => f.Id == id);
        if (folder == null) return await OutOfScope("folder");

        var docs = scope.Documents();
        var documents = await docs.Where(d => d.FolderId == id).OrderByDescending(d => d.UploadedAt)
            .Select(DocumentsController.ListProjection).ToListAsync();
        var subfolders = await db.Folders.Where(f => f.ParentFolderId == id && f.IsActive).OrderBy(f => f.Name)
            .Select(f => new { f.Id, f.Name, f.Description, f.CreatedAt, documents = docs.Count(d => d.FolderId == f.Id) }).ToListAsync();

        var breadcrumb = new List<object>();
        var current = folder;
        var guard = 0;
        while (current != null && guard++ < 20)
        {
            breadcrumb.Insert(0, new { current.Id, current.Name });
            current = current.ParentFolderId == null ? null : await db.Folders.FirstOrDefaultAsync(f => f.Id == current.ParentFolderId);
        }

        return Ok(new
        {
            folder = new
            {
                folder.Id, folder.Name, folder.Description, folder.Icon, folder.Color, folder.CreatedAt, folder.UpdatedAt,
                folder.DepartmentId, folder.CategoryId,
                department = new { folder.Department.Id, folder.Department.Name, folder.Department.Color, folder.Department.Icon },
                category = folder.Category == null ? null : new { folder.Category.Id, folder.Category.Name },
                createdBy = folder.CreatedBy?.DisplayName,
            },
            breadcrumb,
            subfolders,
            documents,
        });
    }

    [HttpPost]
    [RequirePermission("ARC.FOLDERS.CREATE")]
    public async Task<IActionResult> Create([FromBody] FolderRequest r)
    {
        var name = Format.Clean(r.Name, 200);
        var department = r.DepartmentId == null ? null : await scope.Departments().FirstOrDefaultAsync(d => d.Id == r.DepartmentId);
        if (name == null || department == null) return Error("Folder name and a department you have access to are required.");
        if (r.ParentFolderId != null && !await scope.Folders().AnyAsync(f => f.Id == r.ParentFolderId && f.DepartmentId == department.Id))
            return Error("The parent folder is not available in this department.");
        if (await db.Folders.AnyAsync(f => f.Name == name && f.DepartmentId == department.Id && f.ParentFolderId == r.ParentFolderId))
            return Error($"Folder \"{name}\" already exists in {department.Name}.", 409);
        var category = r.CategoryId == null ? null : await db.Categories.FirstOrDefaultAsync(c => c.Id == r.CategoryId && c.IsActive);
        var folder = new Folder
        {
            Name = name, DepartmentId = department.Id, CategoryId = category?.Id, ParentFolderId = r.ParentFolderId,
            Description = Format.Clean(r.Description, 1000), CreatedById = Me.Id,
        };
        db.Folders.Add(folder);
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.Create, "Folders", $"Created folder \"{name}\" in {department.Name}", "Folder", folder.Id, folder.Name);
        return Done($"Folder \"{name}\" created.", new { folder.Id });
    }

    [HttpPut("{id:int}")]
    [RequirePermission("ARC.FOLDERS.EDIT")]
    public async Task<IActionResult> Update(int id, [FromBody] FolderRequest r)
    {
        var folder = await scope.Folders().Include(f => f.Category).Include(f => f.Department).FirstOrDefaultAsync(f => f.Id == id);
        if (folder == null) return await OutOfScope("folder");
        var name = Format.Clean(r.Name, 200);
        if (name == null) return Error("Folder name cannot be empty.");
        if (await db.Folders.AnyAsync(f => f.Id != id && f.Name == name && f.DepartmentId == folder.DepartmentId && f.ParentFolderId == folder.ParentFolderId))
            return Error($"A folder named \"{name}\" already exists in {folder.Department.Name}.", 409);
        var category = r.CategoryId == null ? null : await db.Categories.FirstOrDefaultAsync(c => c.Id == r.CategoryId);
        var description = Format.Clean(r.Description, 1000);
        var changes = AuditService.Diff(("name", folder.Name, name), ("description", folder.Description, description),
            ("category", folder.Category?.Name, category?.Name));
        folder.Name = name;
        folder.Description = description;
        folder.CategoryId = category?.Id;
        folder.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.Update, "Folders", $"Updated folder \"{folder.Name}\"", "Folder", folder.Id, folder.Name, changes);
        return Done($"Folder \"{folder.Name}\" updated.");
    }

    [HttpDelete("{id:int}")]
    [RequirePermission("ARC.FOLDERS.DELETE")]
    public async Task<IActionResult> Delete(int id)
    {
        var folder = await scope.Folders().FirstOrDefaultAsync(f => f.Id == id);
        if (folder == null) return await OutOfScope("folder");
        var docCount = await db.Documents.CountAsync(d => d.FolderId == id);
        var subCount = await db.Folders.CountAsync(f => f.ParentFolderId == id);
        if (docCount > 0 || subCount > 0)
        {
            await audit.LogAsync(AuditAction.Delete, "Folders", $"Blocked deletion of non-empty folder \"{folder.Name}\"",
                "Folder", folder.Id, folder.Name, status: "FAILED");
            return Error($"\"{folder.Name}\" cannot be deleted: it contains {docCount} document(s) and {subCount} subfolder(s).", 409);
        }
        await audit.LogAsync(AuditAction.Delete, "Folders", $"Deleted folder \"{folder.Name}\"", "Folder", folder.Id, folder.Name);
        db.Folders.Remove(folder);
        await db.SaveChangesAsync();
        return Done($"Folder \"{folder.Name}\" deleted.");
    }
}
