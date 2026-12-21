using System.Linq.Expressions;
using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Security;
using BankArchive.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace BankArchive.Api.Controllers;

public sealed record DocumentListItem(
    int Id, string Name, string? FileType, long SizeBytes, string? Category, int? CategoryId, string? Department,
    int? DepartmentId, string? Folder, int? FolderId, string Status, bool IsConfidential, string? UploadedBy,
    int? UploadedById, DateTime UploadedAt, bool HasFile);

public sealed class DocumentQuery
{
    public string? Q { get; set; }
    public int? Department { get; set; }
    public int? Category { get; set; }
    public int? Folder { get; set; }
    public string? FileType { get; set; }
    public string? Status { get; set; }
    public string? DateFrom { get; set; }
    public string? DateTo { get; set; }
    public string? Sort { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 20;

    public bool HasFilters => !string.IsNullOrWhiteSpace(Q) || Department != null || Category != null || Folder != null
                              || !string.IsNullOrWhiteSpace(FileType) || !string.IsNullOrWhiteSpace(Status)
                              || !string.IsNullOrWhiteSpace(DateFrom) || !string.IsNullOrWhiteSpace(DateTo);
}

public sealed record DocumentUpdateRequest(string? Name, string? Description, int? CategoryId, int? FolderId, string? Status, bool? IsConfidential);
public sealed record StatusRequest(string? Status, string? Comment);
public sealed record UploadCompleteRequest(int Count, int Failed, string? Folder);

[Route("api/documents")]
public sealed class DocumentsController(
    ArchiveDbContext db,
    AccessScope scope,
    AuditService audit,
    FileStorage storage,
    Notifier notifier,
    RbacService rbac,
    Clock clock,
    IOptions<ArchiveOptions> archive) : ApiControllerBase
{
    public static readonly Expression<Func<Document, DocumentListItem>> ListProjection = d => new DocumentListItem(
        d.Id, d.Name, d.FileType, d.SizeBytes,
        d.Category != null ? d.Category.Name : null, d.CategoryId,
        d.Department != null ? d.Department.Name : null, d.DepartmentId,
        d.Folder != null ? d.Folder.Name : null, d.FolderId,
        d.Status, d.IsConfidential,
        d.UploadedBy != null
            ? ((d.UploadedBy.FirstName + " " + d.UploadedBy.LastName).Trim() != ""
                ? (d.UploadedBy.FirstName + " " + d.UploadedBy.LastName).Trim() : d.UploadedBy.UserName)
            : null,
        d.UploadedById, d.UploadedAt, d.StoredPath != null);

    public static IQueryable<Document> ApplyFilters(IQueryable<Document> q, DocumentQuery f, Clock clock)
    {
        var text = f.Q?.Trim();
        if (!string.IsNullOrEmpty(text))
            q = q.Where(d => d.Name.Contains(text) || (d.Description != null && d.Description.Contains(text))
                             || (d.Category != null && d.Category.Name.Contains(text))
                             || (d.Folder != null && d.Folder.Name.Contains(text))
                             || (d.Department != null && d.Department.Name.Contains(text)));
        if (f.Department != null) q = q.Where(d => d.DepartmentId == f.Department);
        if (f.Category != null) q = q.Where(d => d.CategoryId == f.Category);
        if (f.Folder != null) q = q.Where(d => d.FolderId == f.Folder);
        var type = f.FileType?.Trim().ToUpperInvariant();
        if (!string.IsNullOrEmpty(type))
        {
            var group = FileRules.FilterGroups.TryGetValue(type, out var g) ? g : new[] { type };
            q = q.Where(d => d.FileType != null && group.Contains(d.FileType));
        }
        if (!string.IsNullOrWhiteSpace(f.Status)) q = q.Where(d => d.Status == f.Status);
        var from = Format.ParseDate(f.DateFrom);
        var to = Format.ParseDate(f.DateTo);
        if (from != null)
        {
            var start = clock.DayStartUtc(from.Value);
            q = q.Where(d => d.UploadedAt >= start);
        }
        if (to != null)
        {
            var end = clock.DayStartUtc(to.Value.AddDays(1));
            q = q.Where(d => d.UploadedAt < end);
        }
        return q;
    }

    public static IQueryable<Document> ApplySort(IQueryable<Document> q, string? sort) => sort switch
    {
        "name" => q.OrderBy(d => d.Name),
        "-name" => q.OrderByDescending(d => d.Name),
        "date" => q.OrderBy(d => d.UploadedAt),
        "size" => q.OrderBy(d => d.SizeBytes),
        "-size" => q.OrderByDescending(d => d.SizeBytes),
        "department" => q.OrderBy(d => d.Department!.Name).ThenByDescending(d => d.UploadedAt),
        "-department" => q.OrderByDescending(d => d.Department!.Name).ThenByDescending(d => d.UploadedAt),
        _ => q.OrderByDescending(d => d.UploadedAt),
    };

    // ======================================================================== register
    [HttpGet]
    [RequirePermission("ARC.DOCUMENTS.VIEW")]
    public async Task<IActionResult> List([FromQuery] DocumentQuery query)
    {
        var page = await ApplySort(ApplyFilters(scope.Documents(), query, clock), query.Sort)
            .Select(ListProjection).ToPageAsync(query.Page, query.PageSize, 20);
        return Ok(new { page, scopeNotice = scope.Notice(), filtersActive = query.HasFilters });
    }

    /// <summary>Quick search (dashboard): first 200 matches; logs the search term.</summary>
    [HttpGet("search")]
    [RequirePermission("ARC.DOCUMENTS.VIEW")]
    public async Task<IActionResult> Search([FromQuery] DocumentQuery query)
    {
        if (!query.HasFilters) return Ok(new { documents = Array.Empty<DocumentListItem>(), count = 0 });
        var docs = await ApplySort(ApplyFilters(scope.Documents(), query, clock), query.Sort).Select(ListProjection).Take(200).ToListAsync();
        if (!string.IsNullOrWhiteSpace(query.Q))
            await audit.LogAsync(AuditAction.Search, "Documents", $"Searched \"{Truncate(query.Q, 100)}\" - {docs.Count} result(s)");
        return Ok(new { documents = docs, count = docs.Count });
    }

    /// <summary>Lists for filters, the explorer and the upload wizard, limited to the user's scope.</summary>
    [HttpGet("lookups")]
    [RequirePermission("ARC.DOCUMENTS.VIEW")]
    public async Task<IActionResult> Lookups()
    {
        var docs = scope.Documents();
        var deptCounts = await docs.Where(d => d.DepartmentId != null).GroupBy(d => d.DepartmentId!.Value)
            .Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count);
        var folderCounts = await scope.Folders().GroupBy(f => f.DepartmentId)
            .Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count);
        var departments = (await scope.Departments().OrderBy(d => d.Name)
                .Select(d => new { d.Id, d.Name, d.Code, d.Icon, d.Color, d.Description }).ToListAsync())
            .Select(d => new
            {
                d.Id, d.Name, d.Code, d.Icon, d.Color, d.Description,
                documents = deptCounts.GetValueOrDefault(d.Id), folders = folderCounts.GetValueOrDefault(d.Id),
            });
        return Ok(new
        {
            departments,
            categories = await db.Categories.Where(c => c.IsActive).OrderBy(c => c.Name)
                .Select(c => new { c.Id, c.Name, c.Icon, c.Color, c.CategoryType }).ToListAsync(),
            folders = await scope.Folders().OrderBy(f => f.Name)
                .Select(f => new { f.Id, f.Name, f.DepartmentId, f.CategoryId, f.ParentFolderId }).ToListAsync(),
            statuses = DocumentStatus.Labels.Select(s => new { value = s.Key, label = s.Value }),
            allowedExtensions = FileRules.AllowedExtensions,
            maxUploadMb = archive.Value.MaxUploadMb,
            makerChecker = archive.Value.MakerChecker,
            scopeNotice = scope.Notice(),
        });
    }

    /// <summary>Explorer level 2: categories and folders of one department, with document counts.</summary>
    [HttpGet("explorer/{departmentId:int}")]
    [RequirePermission("ARC.DOCUMENTS.VIEW")]
    public async Task<IActionResult> Explorer(int departmentId)
    {
        if (!await scope.Departments().AnyAsync(d => d.Id == departmentId)) return await OutOfScope("department");
        var docs = scope.Documents().Where(d => d.DepartmentId == departmentId);
        var categories = await docs.GroupBy(d => new { d.CategoryId, Name = d.Category != null ? d.Category.Name : null })
            .Select(g => new { id = g.Key.CategoryId, name = g.Key.Name ?? "Uncategorized", count = g.Count() })
            .OrderBy(x => x.name).ToListAsync();
        var folders = await scope.Folders().Where(f => f.DepartmentId == departmentId).OrderBy(f => f.Name)
            .Select(f => new
            {
                f.Id, f.Name, f.CategoryId, f.Description,
                count = docs.Count(d => d.FolderId == f.Id),
                categories = docs.Where(d => d.FolderId == f.Id).Select(d => d.CategoryId).Distinct().ToList(),
            }).ToListAsync();
        return Ok(new { categories, folders });
    }

    // ======================================================================== one record
    [HttpGet("{id:int}")]
    [RequirePermission("ARC.DOCUMENTS.VIEW")]
    public async Task<IActionResult> Get(int id)
    {
        var doc = await scope.Documents()
            .Include(d => d.Department).Include(d => d.Folder).Include(d => d.Category)
            .Include(d => d.UploadedBy).Include(d => d.ApprovedBy)
            .FirstOrDefaultAsync(d => d.Id == id);
        if (doc == null)
            return await db.Documents.AnyAsync(d => d.Id == id) ? await OutOfScope("document") : NotFound(new { message = "Document not found." });

        doc.ViewCount += 1;
        doc.LastAccessed = DateTime.UtcNow;
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.View, "Documents", $"Opened document \"{doc.Name}\"", "Document", doc.Id, doc.Name);

        var related = await scope.Documents()
            .Where(d => d.Id != doc.Id && ((doc.CategoryId != null && d.CategoryId == doc.CategoryId) || d.DepartmentId == doc.DepartmentId))
            .OrderByDescending(d => d.UploadedAt).Take(6).Select(ListProjection).ToListAsync();

        object? history = null;
        if (Me.Has("AUD.ACTIVITY_LOG.VIEW"))
            history = await db.AuditLogs.Where(l => l.EntityName == "Document" && l.EntityId == doc.Id)
                .OrderByDescending(l => l.CreatedAt).Take(15)
                .Select(l => new { l.Id, l.UserName, l.Action, l.Description, l.Status, l.CreatedAt }).ToListAsync();

        var folders = doc.DepartmentId == null ? new List<object>()
            : (await scope.Folders().Where(f => f.DepartmentId == doc.DepartmentId).OrderBy(f => f.Name)
                .Select(f => new { f.Id, f.Name }).ToListAsync()).Cast<object>().ToList();

        return Ok(new
        {
            document = Detail(doc),
            related,
            history,
            folders,
            permissions = await CapabilitiesAsync(doc),
        });
    }

    [HttpPut("{id:int}")]
    [RequirePermission("ARC.DOCUMENTS.EDIT")]
    public async Task<IActionResult> Update(int id, [FromBody] DocumentUpdateRequest r)
    {
        var doc = await scope.Documents().Include(d => d.Category).Include(d => d.Folder).FirstOrDefaultAsync(d => d.Id == id);
        if (doc == null) return await OutOfScope("document");
        var name = Format.Clean(r.Name, 255);
        if (name == null) return Error("Document name cannot be empty.");

        var category = r.CategoryId == null ? doc.Category : await db.Categories.FirstOrDefaultAsync(c => c.Id == r.CategoryId && c.IsActive);
        if (r.CategoryId != null && category == null) return Error("Please select a valid category.");
        var folder = r.FolderId == null ? doc.Folder
            : await scope.Folders().FirstOrDefaultAsync(f => f.Id == r.FolderId && f.DepartmentId == doc.DepartmentId);
        if (r.FolderId != null && folder == null) return Error("The selected folder is not available in this department.");
        var confidential = r.IsConfidential != null && Me.Has("ARC.DOCUMENTS.VIEW_CONFIDENTIAL") ? r.IsConfidential.Value : doc.IsConfidential;
        var description = Format.Clean(r.Description, 4000);

        string? statusChange = null;
        if (!string.IsNullOrWhiteSpace(r.Status) && r.Status != doc.Status)
        {
            if (!Me.Has("ARC.DOCUMENTS.APPROVE")) return await Deny("ARC.DOCUMENTS.APPROVE");
            var error = await StatusChangeErrorAsync(doc, r.Status);
            if (error != null) return Error(error);
            statusChange = r.Status;
        }

        var changes = AuditService.Diff(
            ("name", doc.Name, name), ("description", doc.Description, description),
            ("category", doc.Category?.Name, category?.Name), ("folder", doc.Folder?.Name, folder?.Name),
            ("confidential", doc.IsConfidential, confidential), ("status", doc.Status, statusChange ?? doc.Status));
        if (changes.Count == 0) return Done("No changes were made.");

        doc.Name = name;
        doc.Description = description;
        doc.CategoryId = category?.Id;
        doc.FolderId = folder?.Id;
        doc.IsConfidential = confidential;
        if (statusChange != null) ApplyStatus(doc, statusChange);
        doc.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        await audit.LogAsync(statusChange != null && changes.Count == 1 ? StatusAction(statusChange) : AuditAction.Update,
            "Documents", $"Updated document \"{doc.Name}\"", "Document", doc.Id, doc.Name, changes);
        return Done("Document details updated.");
    }

    /// <summary>Approve, reject or archive (checker step).</summary>
    [HttpPost("{id:int}/status")]
    [RequirePermission("ARC.DOCUMENTS.APPROVE")]
    public async Task<IActionResult> SetStatus(int id, [FromBody] StatusRequest r)
    {
        var doc = await scope.Documents().FirstOrDefaultAsync(d => d.Id == id);
        if (doc == null) return await OutOfScope("document");
        var status = r.Status ?? "";
        var error = await StatusChangeErrorAsync(doc, status);
        if (error != null) return Error(error);
        var old = doc.Status;
        ApplyStatus(doc, status);
        await db.SaveChangesAsync();
        var comment = Format.Clean(r.Comment, 500);
        await audit.LogAsync(StatusAction(status), "Documents",
            $"{DocumentStatus.Label(status)} document \"{doc.Name}\"" + (comment != null ? $": {comment}" : ""),
            "Document", doc.Id, doc.Name, AuditService.Diff(("status", old, status)));
        if (doc.UploadedById != null && doc.UploadedById != Me.Id)
            await notifier.NotifyAsync(doc.UploadedById.Value,
                $"Your document \"{doc.Name}\" was marked {DocumentStatus.Label(status).ToLowerInvariant()} by {Me.User.DisplayName}"
                + (comment != null ? $": {comment}" : "."),
                status == DocumentStatus.Rejected ? NotificationType.Warning : NotificationType.Success, $"/documents/{doc.Id}");
        return Done($"Document marked {DocumentStatus.Label(status).ToLowerInvariant()}.");
    }

    [HttpDelete("{id:int}")]
    [RequirePermission("ARC.DOCUMENTS.DELETE")]
    public async Task<IActionResult> Delete(int id)
    {
        var doc = await scope.Documents().Include(d => d.Department).Include(d => d.Folder).Include(d => d.Category)
            .FirstOrDefaultAsync(d => d.Id == id);
        if (doc == null) return await OutOfScope("document");
        await audit.LogAsync(AuditAction.Delete, "Documents", $"Deleted document \"{doc.Name}\"", "Document", doc.Id, doc.Name,
            new { department = doc.Department?.Name, folder = doc.Folder?.Name, category = doc.Category?.Name, size = Format.Size(doc.SizeBytes), sha256 = doc.Sha256 });
        var path = doc.StoredPath;
        db.Documents.Remove(doc);
        await db.SaveChangesAsync();
        storage.DeleteDocument(path);
        return Done($"Document \"{doc.Name}\" was deleted.", new { folderId = doc.FolderId });
    }

    // ======================================================================== upload
    [HttpPost]
    [RequirePermission("ARC.DOCUMENTS.CREATE")]
    [RequestFormLimits(MultipartBodyLengthLimit = 1L << 31)]
    [RequestSizeLimit(1L << 31)]
    public async Task<IActionResult> Upload([FromForm] UploadForm form, CancellationToken ct)
    {
        var department = form.DepartmentId == null ? null : await scope.Departments().FirstOrDefaultAsync(d => d.Id == form.DepartmentId, ct);
        if (department == null) return Error("Please select a valid department you have access to.");

        // --- folder: select existing or create new
        Folder? folder = null;
        var folderCreated = false;
        if (form.FolderId != null)
        {
            folder = await scope.Folders().FirstOrDefaultAsync(f => f.Id == form.FolderId && f.DepartmentId == department.Id, ct);
            if (folder == null) return Error("The selected folder does not exist in this department.");
        }
        else if (!string.IsNullOrWhiteSpace(form.FolderName))
        {
            var folderName = form.FolderName.Trim();
            if (folderName.Length > 200) return Error("Folder name is too long (max 200 characters).");
            folder = await db.Folders.FirstOrDefaultAsync(f => f.Name == folderName && f.DepartmentId == department.Id && f.ParentFolderId == null, ct);
            if (folder == null)
            {
                folder = new Folder
                {
                    Name = folderName, DepartmentId = department.Id, CategoryId = form.CategoryId, CreatedById = Me.Id,
                    Description = $"Created during document upload by {Me.User.UserName}",
                };
                db.Folders.Add(folder);
                await db.SaveChangesAsync(ct);
                folderCreated = true;
                await audit.LogAsync(AuditAction.Create, "Folders", $"Created folder \"{folder.Name}\" in {department.Name} during upload",
                    "Folder", folder.Id, folder.Name);
            }
            else if (!folder.IsActive)
            {
                folder.IsActive = true;
                await db.SaveChangesAsync(ct);
            }
        }
        if (folder == null) return Error("Please select or create a folder.");

        var file = form.File;
        if (file == null || file.Length == 0) return Error("Please choose a file to upload.");
        var originalName = Path.GetFileName(file.FileName);
        var ext = Path.GetExtension(originalName).TrimStart('.').ToLowerInvariant();
        if (!FileRules.AllowedExtensions.Contains(ext)) return Error($"File type \".{ext}\" is not permitted.");
        var maxBytes = archive.Value.MaxUploadMb * 1024L * 1024L;
        if (file.Length > maxBytes) return Error($"\"{originalName}\" exceeds the {archive.Value.MaxUploadMb} MB limit.");

        var category = form.CategoryId == null ? null : await db.Categories.FirstOrDefaultAsync(c => c.Id == form.CategoryId && c.IsActive, ct);
        if (category == null) return Error("Please select a valid category.");

        var confidential = form.IsConfidential && Me.Has("ARC.DOCUMENTS.VIEW_CONFIDENTIAL");
        var displayName = Format.Clean(form.Name, 255) ?? Format.Clean(originalName, 255)!;
        var (relative, sha) = await storage.SaveDocumentAsync(file, ext, ct);
        var autoApprove = !archive.Value.MakerChecker && Me.Has("ARC.DOCUMENTS.APPROVE");

        var doc = new Document
        {
            Name = displayName, FileType = ext.ToUpperInvariant(), SizeBytes = file.Length, CategoryId = category.Id,
            DepartmentId = department.Id, FolderId = folder.Id, Description = Format.Clean(form.Description, 4000),
            StoredPath = relative, OriginalFileName = Format.Clean(originalName, 255), Sha256 = sha,
            IsConfidential = confidential, UploadedById = Me.Id,
            Status = autoApprove ? DocumentStatus.Approved : DocumentStatus.Pending,
            ApprovedById = autoApprove ? Me.Id : null, ApprovedAt = autoApprove ? DateTime.UtcNow : null,
        };
        db.Documents.Add(doc);
        await db.SaveChangesAsync(ct);

        await audit.LogAsync(AuditAction.Upload, "Documents",
            $"Uploaded \"{doc.Name}\" ({Format.Size(doc.SizeBytes)}) to {department.Name} / {folder.Name}", "Document", doc.Id, doc.Name,
            new { department = department.Name, folder = folder.Name, category = category.Name, confidential, sha256 = sha });

        return Ok(new
        {
            status = "success", message = $"\"{doc.Name}\" uploaded to {folder.Name}.",
            documentId = doc.Id, folderId = folder.Id, folderName = folder.Name, folderCreated, documentStatus = doc.Status,
        });
    }

    /// <summary>Called once by the upload wizard after a batch: one notification per batch, and one to approvers.</summary>
    [HttpPost("upload-complete")]
    [RequirePermission("ARC.DOCUMENTS.CREATE")]
    public async Task<IActionResult> UploadComplete([FromBody] UploadCompleteRequest r)
    {
        if (r.Count > 0)
        {
            await notifier.NotifyAsync(Me.Id,
                $"{r.Count} document(s) uploaded to \"{r.Folder}\"" + (r.Failed > 0 ? $", {r.Failed} failed." : "."),
                r.Failed > 0 ? NotificationType.Warning : NotificationType.Success, "/documents");
            if (archive.Value.MakerChecker || !Me.Has("ARC.DOCUMENTS.APPROVE"))
                await notifier.NotifyHoldersAsync("ARC.DOCUMENTS.APPROVE",
                    $"{r.Count} document(s) from {Me.User.DisplayName} in \"{r.Folder}\" await approval.",
                    NotificationType.Info, "/documents?status=PENDING");
        }
        return Ok(new { status = "success" });
    }

    // ======================================================================== file delivery
    /// <summary>Streams the file. Inline for previewable types (needs View); as attachment otherwise (needs Download).</summary>
    [HttpGet("{id:int}/file")]
    [RequirePermission("ARC.DOCUMENTS.VIEW")]
    public async Task<IActionResult> GetFile(int id, [FromQuery] bool download = false)
    {
        var doc = await scope.Documents().FirstOrDefaultAsync(d => d.Id == id);
        if (doc == null) return await OutOfScope("document");
        var ext = doc.Extension;
        var inline = !download && FileRules.InlineTypes.ContainsKey(ext);
        if (!inline && !Me.Has("ARC.DOCUMENTS.EXPORT")) return await Deny("ARC.DOCUMENTS.EXPORT");

        var path = storage.DocumentPath(doc.StoredPath);
        if (path == null)
        {
            await audit.LogAsync(inline ? AuditAction.View : AuditAction.Download, "Documents",
                $"File missing on storage for \"{doc.Name}\"", "Document", doc.Id, doc.Name, status: "FAILED");
            return NotFound(new { status = "error", message = "File not found on server." });
        }

        var fileName = doc.Name.EndsWith($".{ext}", StringComparison.OrdinalIgnoreCase) ? doc.Name : $"{doc.Name}.{ext}";
        Response.Headers.CacheControl = "private, no-store";
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        if (!inline)
        {
            doc.DownloadCount += 1;
            doc.LastAccessed = DateTime.UtcNow;
            await db.SaveChangesAsync();
            await audit.LogAsync(AuditAction.Download, "Documents", $"Downloaded \"{doc.Name}\"", "Document", doc.Id, doc.Name);
            return PhysicalFile(path, "application/octet-stream", fileName);
        }
        return PhysicalFile(path, FileRules.InlineTypes[ext], enableRangeProcessing: true);
    }

    /// <summary>Preview metadata (and text content for txt/csv) for the preview window.</summary>
    [HttpGet("{id:int}/preview")]
    [RequirePermission("ARC.DOCUMENTS.VIEW")]
    public async Task<IActionResult> Preview(int id)
    {
        var doc = await scope.Documents().Include(d => d.Department).Include(d => d.Folder).Include(d => d.Category)
            .Include(d => d.UploadedBy).FirstOrDefaultAsync(d => d.Id == id);
        if (doc == null) return await OutOfScope("document");
        doc.ViewCount += 1;
        doc.LastAccessed = DateTime.UtcNow;
        await db.SaveChangesAsync();
        await audit.LogAsync(AuditAction.View, "Documents", $"Previewed \"{doc.Name}\"", "Document", doc.Id, doc.Name);

        string? content = null;
        if (doc.Extension is "txt" or "csv")
        {
            var path = storage.DocumentPath(doc.StoredPath);
            if (path != null)
            {
                using var reader = new StreamReader(path, detectEncodingFromByteOrderMarks: true);
                var buffer = new char[100_000];
                var n = await reader.ReadBlockAsync(buffer, 0, buffer.Length);
                content = new string(buffer, 0, n);
            }
            else content = "Unable to read file content.";
        }
        return Ok(new { document = Detail(doc), content, permissions = await CapabilitiesAsync(doc) });
    }

    /// <summary>Records a print; the browser then prints the file it fetched.</summary>
    [HttpPost("{id:int}/print")]
    [RequirePermission("ARC.DOCUMENTS.PRINT")]
    public async Task<IActionResult> Print(int id)
    {
        var doc = await scope.Documents().FirstOrDefaultAsync(d => d.Id == id);
        if (doc == null) return await OutOfScope("document");
        if (!FileRules.Printable.Contains(doc.Extension)) return Error("This file type cannot be printed from the browser.");
        if (storage.DocumentPath(doc.StoredPath) == null) return Error("File not found on server.", 404);
        await audit.LogAsync(AuditAction.Print, "Documents", $"Printed \"{doc.Name}\"", "Document", doc.Id, doc.Name);
        return Ok(new { status = "success" });
    }

    // ======================================================================== helpers
    private object Detail(Document d) => new
    {
        d.Id, d.Name, d.FileType, d.SizeBytes, size = Format.Size(d.SizeBytes), extension = d.Extension,
        d.Description, d.Status, statusLabel = DocumentStatus.Label(d.Status), d.Version, d.IsConfidential,
        department = d.Department == null ? null : new { d.Department.Id, d.Department.Name, d.Department.Color, d.Department.Icon },
        folder = d.Folder == null ? null : new { d.Folder.Id, d.Folder.Name },
        category = d.Category == null ? null : new { d.Category.Id, d.Category.Name },
        uploadedBy = d.UploadedBy == null ? null : new { d.UploadedBy.Id, name = d.UploadedBy.DisplayName },
        approvedBy = d.ApprovedBy == null ? null : new { d.ApprovedBy.Id, name = d.ApprovedBy.DisplayName },
        d.ApprovedAt, d.UploadedAt, d.UpdatedAt, d.LastAccessed, d.ViewCount, d.DownloadCount,
        d.OriginalFileName, d.Sha256, hasFile = d.StoredPath != null,
        isPrintable = d.StoredPath != null && FileRules.Printable.Contains(d.Extension),
        isInline = FileRules.InlineTypes.ContainsKey(d.Extension),
    };

    private async Task<object> CapabilitiesAsync(Document d) => new
    {
        canEdit = Me.Has("ARC.DOCUMENTS.EDIT"),
        canDelete = Me.Has("ARC.DOCUMENTS.DELETE"),
        canApprove = Me.Has("ARC.DOCUMENTS.APPROVE") && await SelfApprovalBlockedAsync(d) == false,
        selfApprovalBlocked = Me.Has("ARC.DOCUMENTS.APPROVE") && await SelfApprovalBlockedAsync(d),
        canDownload = Me.Has("ARC.DOCUMENTS.EXPORT"),
        canPrint = Me.Has("ARC.DOCUMENTS.PRINT"),
        canSetConfidential = Me.Has("ARC.DOCUMENTS.VIEW_CONFIDENTIAL"),
    };

    private async Task<bool> SelfApprovalBlockedAsync(Document d) =>
        archive.Value.MakerChecker && d.UploadedById == Me.Id && !await rbac.IsSystemAdminAsync(Me.Id);

    private async Task<string?> StatusChangeErrorAsync(Document doc, string status)
    {
        if (!DocumentStatus.Labels.ContainsKey(status)) return "Unknown status.";
        if (status == DocumentStatus.Approved && await SelfApprovalBlockedAsync(doc))
            return "Maker-checker control: a document must be approved by someone other than the person who uploaded it.";
        return null;
    }

    private void ApplyStatus(Document doc, string status)
    {
        doc.Status = status;
        doc.UpdatedAt = DateTime.UtcNow;
        if (status == DocumentStatus.Approved)
        {
            doc.ApprovedById = Me.Id;
            doc.ApprovedAt = DateTime.UtcNow;
        }
    }

    private static string StatusAction(string status) => status switch
    {
        DocumentStatus.Approved => AuditAction.Approve,
        DocumentStatus.Rejected => AuditAction.Reject,
        _ => AuditAction.Update,
    };

    private static string Truncate(string s, int max) => s.Length > max ? s[..max] : s;
}

public sealed class UploadForm
{
    public IFormFile? File { get; set; }
    public int? DepartmentId { get; set; }
    public int? FolderId { get; set; }
    public string? FolderName { get; set; }
    public int? CategoryId { get; set; }
    public string? Name { get; set; }
    public string? Description { get; set; }
    public bool IsConfidential { get; set; }
}
