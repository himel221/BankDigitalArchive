using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Security;
using BankArchive.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace BankArchive.Api.Controllers;

/// <summary>
/// Download (CSV) and print of every module's list.
///   GET /api/reports/{module}/csv     needs the module's Download (EXPORT) right
///   GET /api/reports/{module}/print   needs the module's Print right; returns rows for the print page
/// The query string takes the same filters as the module's own page; rows are limited to what the user may see.
/// </summary>
[Route("api/reports")]
public sealed class ReportsController(ArchiveDbContext db, AccessScope scope, AuditService audit, RbacService rbac, Clock clock) : ApiControllerBase
{
    private const int PrintLimit = 2000;
    private const int CsvLimit = 100_000;

    /// <summary>Links (optional): per row, a path to open from column LinkColumn (print view only).</summary>
    private sealed record Report(List<string> Columns, List<object?[]> Rows, int Total, List<string?>? Links = null, int LinkColumn = -1);

    private static readonly string[] Modules = { "document", "folder", "department", "category", "filetype", "user", "role", "activity_log", "login_log" };

    [HttpGet("{module}/{output}")]
    [CheckedInAction("ARC.DOCUMENTS.EXPORT", "ARC.DOCUMENTS.PRINT", "ARC.FOLDERS.EXPORT", "ARC.FOLDERS.PRINT",
        "MDM.DEPARTMENTS.EXPORT", "MDM.DEPARTMENTS.PRINT", "MDM.CATEGORIES.EXPORT", "MDM.CATEGORIES.PRINT",
        "MDM.FILE_TYPES.EXPORT", "MDM.FILE_TYPES.PRINT", "SEC.USERS.EXPORT", "SEC.USERS.PRINT", "SEC.ROLES.EXPORT",
        "SEC.ROLES.PRINT", "AUD.ACTIVITY_LOG.EXPORT", "AUD.ACTIVITY_LOG.PRINT", "AUD.LOGIN_LOG.EXPORT", "AUD.LOGIN_LOG.PRINT")]
    public async Task<IActionResult> Get(string module, string output)
    {
        if (!Modules.Contains(module) || output is not ("csv" or "print")) return NotFound(new { message = "Unknown report." });
        var needed = PermissionRegistry.ActionCode(module, output == "csv" ? "export" : "print");
        if (!Me.Has(needed)) return await Deny(needed);

        var limit = output == "csv" ? CsvLimit : PrintLimit;
        var report = await BuildAsync(module, limit);
        var label = PermissionRegistry.ScreensByKey[module].Label;
        if (output == "csv")
        {
            await audit.LogAsync(AuditAction.Export, label, $"Downloaded {label} list ({report.Rows.Count} rows)");
            var bytes = Csv.Build(report.Columns, report.Rows);
            return File(bytes, "text/csv; charset=utf-8", $"{module.Replace('_', '-')}-{clock.LocalNow:yyyyMMdd}.csv");
        }
        await audit.LogAsync(AuditAction.Print, label, $"Printed {label} list ({report.Rows.Count} rows)");
        return Ok(new
        {
            title = label,
            columns = report.Columns,
            rows = report.Rows,
            total = report.Total,
            links = report.Links,
            linkColumn = report.LinkColumn,
            truncated = report.Total > report.Rows.Count,
            limit,
            printedAt = DateTime.UtcNow,
            printedBy = Me.User.DisplayName,
        });
    }

    private async Task<Report> BuildAsync(string module, int limit)
    {
        string Name(string? first, string? last, string? user) =>
            string.IsNullOrWhiteSpace($"{first} {last}".Trim()) ? user ?? "" : $"{first} {last}".Trim();

        switch (module)
        {
            case "document":
            {
                var f = new DocumentQuery
                {
                    Q = Request.Query["q"], FileType = Request.Query["fileType"], Status = Request.Query["status"],
                    DateFrom = Request.Query["dateFrom"], DateTo = Request.Query["dateTo"], Sort = Request.Query["sort"],
                    Department = int.TryParse(Request.Query["department"], out var dp) ? dp : null,
                    Category = int.TryParse(Request.Query["category"], out var cp) ? cp : null,
                    Folder = int.TryParse(Request.Query["folder"], out var fp) ? fp : null,
                };
                var q = DocumentsController.ApplySort(DocumentsController.ApplyFilters(scope.Documents(), f, clock), f.Sort);
                var rows = await q.Take(limit).Select(d => new
                {
                    d.Name, d.FileType, Department = d.Department != null ? d.Department.Name : "", Category = d.Category != null ? d.Category.Name : "",
                    Folder = d.Folder != null ? d.Folder.Name : "", d.Status, d.IsConfidential, d.SizeBytes,
                    U1 = d.UploadedBy != null ? d.UploadedBy.FirstName : null, U2 = d.UploadedBy != null ? d.UploadedBy.LastName : null,
                    U3 = d.UploadedBy != null ? d.UploadedBy.UserName : null, d.UploadedAt, d.Sha256,
                }).ToListAsync();
                return new Report(
                    new() { "Name", "Type", "Department", "Category", "Folder", "Status", "Confidential", "Size", "Uploaded by", "Uploaded", "SHA-256" },
                    rows.Select(d => new object?[]
                    {
                        d.Name, d.FileType, d.Department, d.Category, d.Folder, DocumentStatus.Label(d.Status), d.IsConfidential,
                        Format.Size(d.SizeBytes), Name(d.U1, d.U2, d.U3), clock.Stamp(d.UploadedAt), d.Sha256,
                    }).ToList(), await q.CountAsync());
            }
            case "folder":
            {
                // One row per file: Department > Folder > Customer Name / A/C Number > File. Empty folders get one row.
                int? dept = int.TryParse(Request.Query["department"], out var dv) ? dv : null;
                var search = Request.Query["search"].ToString();
                if (string.IsNullOrEmpty(search)) search = Request.Query["q"].ToString();
                var docs = scope.Documents();
                var q = FoldersController.Filter(scope.Folders(), dept, search)
                    .OrderBy(f => f.Department.Name).ThenBy(f => f.ParentFolder != null ? f.ParentFolder.Name : f.Name).ThenBy(f => f.Name);
                var folders = await q.Take(limit).Select(f => new
                {
                    f.Name, Department = f.Department.Name, Parent = f.ParentFolder != null ? f.ParentFolder.Name : null,
                    Files = docs.Where(d => d.FolderId == f.Id).OrderBy(d => d.Name)
                        .Select(d => new { d.Id, d.Name, d.UploadedAt }).ToList(),
                }).ToListAsync();
                var rows = new List<object?[]>();
                var links = new List<string?>();
                foreach (var f in folders)
                {
                    // A folder with a parent is a Customer / A/C folder; otherwise it is the top-level folder itself.
                    var folderName = f.Parent ?? f.Name;
                    var customer = f.Parent != null ? f.Name : "";
                    if (f.Files.Count == 0)
                    {
                        rows.Add(new object?[] { f.Department, folderName, customer, "", "" });
                        links.Add(null);
                    }
                    foreach (var d in f.Files)
                    {
                        rows.Add(new object?[] { f.Department, folderName, customer, d.Name, clock.Stamp(d.UploadedAt) });
                        links.Add($"/documents/{d.Id}");
                    }
                }
                var folderTotal = await q.CountAsync();
                return new Report(new() { "Department", "Folder", "Customer Name / A/C Number", "File name", "Uploaded" }, rows,
                    rows.Count + Math.Max(0, folderTotal - folders.Count), links, 3);
            }
            case "department":
            {
                var q = Request.Query["q"].ToString();
                var rows = await db.Departments.Where(d => d.IsActive && (q == "" || d.Name.Contains(q))).OrderBy(d => d.Name).Take(limit)
                    .Select(d => new
                    {
                        d.Name, d.Code, d.Head, d.Email, d.Phone, d.Location, d.Description,
                        Folders = db.Folders.Count(f => f.DepartmentId == d.Id), Documents = db.Documents.Count(x => x.DepartmentId == d.Id),
                    }).ToListAsync();
                return new Report(new() { "Department", "Code", "Head", "Email", "Phone", "Location", "Description", "Folders", "Documents" },
                    rows.Select(d => new object?[] { d.Name, d.Code, d.Head, d.Email, d.Phone, d.Location, d.Description, d.Folders, d.Documents }).ToList(),
                    rows.Count);
            }
            case "category":
            {
                var q = Request.Query["q"].ToString();
                var rows = await db.Categories.Where(c => c.IsActive && (q == "" || c.Name.Contains(q))).OrderBy(c => c.Name).Take(limit)
                    .Select(c => new { c.Name, c.CategoryType, c.Description, Documents = db.Documents.Count(x => x.CategoryId == c.Id) }).ToListAsync();
                return new Report(new() { "Category", "Type", "Description", "Documents" },
                    rows.Select(c => new object?[] { c.Name, CategoryTypes.Labels.GetValueOrDefault(c.CategoryType, c.CategoryType), c.Description, c.Documents }).ToList(),
                    rows.Count);
            }
            case "filetype":
            {
                var q = Request.Query["q"].ToString();
                var rows = await db.FileTypes.Where(t => t.IsActive && (q == "" || t.Name.Contains(q))).OrderBy(t => t.Name).Take(limit)
                    .Select(t => new { t.Name, t.Extension, t.Description, Documents = db.Documents.Count(x => x.FileType == t.Name), t.CreatedAt }).ToListAsync();
                return new Report(new() { "File type", "Extension", "Description", "Documents", "Added" },
                    rows.Select(t => new object?[] { t.Name, t.Extension, t.Description, t.Documents, clock.Stamp(t.CreatedAt) }).ToList(), rows.Count);
            }
            case "user":
            {
                var f = new UserQuery
                {
                    Q = Request.Query["q"], Status = Request.Query["status"],
                    Role = int.TryParse(Request.Query["role"], out var r) ? r : null,
                    Department = int.TryParse(Request.Query["department"], out var d) ? d : null,
                };
                var q = UsersController.Filter(db, f);
                var now = DateTime.UtcNow;
                var rows = await q.Take(limit).Select(u => new
                {
                    u.UserName, u.FirstName, u.LastName, u.Email, u.EmployeeId, u.Designation, u.IsSuperUser, u.IsActive, u.ApprovedAt,
                    Department = u.Department != null ? u.Department.Name : "", u.LastLogin,
                    Roles = u.UserRoles.Select(ur => new { ur.Role.Name, ur.ExpiresAt }).ToList(),
                }).ToListAsync();
                return new Report(
                    new() { "Username", "Full name", "Email", "Employee ID", "Designation", "Roles", "Department", "Status", "Last sign-in" },
                    rows.Select(u => new object?[]
                    {
                        u.UserName, $"{u.FirstName} {u.LastName}".Trim(), u.Email, u.EmployeeId, u.Designation,
                        u.IsSuperUser ? "Superuser"
                            : string.Join("; ", u.Roles.Select(x => x.Name + (x.ExpiresAt != null ? $" (until {clock.Stamp(x.ExpiresAt)})" : ""))),
                        u.Department,
                        u.IsActive ? "Active" : u.ApprovedAt != null ? "Deactivated" : "Pending", clock.Stamp(u.LastLogin),
                    }).ToList(), await q.CountAsync());
            }
            case "role":
            {
                var roles = await db.Roles.OrderByDescending(r => r.Level).ThenBy(r => r.Name)
                    .Select(r => new { r.Id, r.Name, r.Description, r.IsActive, Members = r.UserRoles.Count() }).ToListAsync();
                var codes = await rbac.AllRoleCodesAsync();
                string Rights(int id)
                {
                    var held = PermissionRegistry.Effective(codes.GetValueOrDefault(id) ?? new HashSet<string>());
                    var parts = new List<string>();
                    foreach (var s in PermissionRegistry.Screens)
                    {
                        var on = PermissionRegistry.Actions.Where(a => s.Actions.ContainsKey(a.Key) && held.Contains(s.Actions[a.Key].Code)).Select(a => a.Label)
                            .Concat(s.Extras.Where(x => held.Contains(x.Code)).Select(x => x.Label)).ToList();
                        if (on.Count > 0) parts.Add($"{s.Label}: {string.Join(", ", on)}");
                    }
                    return string.Join("; ", parts);
                }
                return new Report(new() { "Role", "Description", "Status", "Users", "Permissions" },
                    roles.Select(r => new object?[] { r.Name, r.Description, r.IsActive ? "Active" : "Disabled", r.Members, Rights(r.Id) }).ToList(),
                    roles.Count);
            }
            case "activity_log":
            {
                var f = new ActivityQuery
                {
                    Q = Request.Query["q"], Action = Request.Query["action"], Module = Request.Query["module"], Status = Request.Query["status"],
                    DateFrom = Request.Query["dateFrom"], DateTo = Request.Query["dateTo"],
                    User = int.TryParse(Request.Query["user"], out var u) ? u : null,
                };
                var q = LogsController.ActivityQueryable(db, Me, f, clock);
                var rows = await q.Take(limit).ToListAsync();
                return new Report(new() { "Timestamp", "User", "Action", "Module", "Object", "Description", "Status", "IP Address", "Method", "Path" },
                    rows.Select(l => new object?[]
                    {
                        clock.Stamp(l.CreatedAt), l.UserName, AuditAction.Labels.GetValueOrDefault(l.Action, l.Action), l.Module, l.EntityLabel,
                        l.Description, l.Status, l.IpAddress, l.RequestMethod, l.RequestPath,
                    }).ToList(), await q.CountAsync());
            }
            default: // login_log
            {
                var f = new LoginQuery
                {
                    Q = Request.Query["q"], Event = Request.Query["event"], Result = Request.Query["result"],
                    DateFrom = Request.Query["dateFrom"], DateTo = Request.Query["dateTo"],
                };
                var q = LogsController.LoginQueryable(db, f, clock);
                var rows = await q.Take(limit).ToListAsync();
                return new Report(new() { "Timestamp", "Username", "Event", "Reason", "IP Address", "Browser", "OS", "Device", "User Agent" },
                    rows.Select(l => new object?[]
                    {
                        clock.Stamp(l.CreatedAt), l.UserName, LoginEvent.Labels.GetValueOrDefault(l.Event, l.Event), l.Reason, l.IpAddress,
                        l.Browser, l.Os, l.Device, l.UserAgent,
                    }).ToList(), await q.CountAsync());
            }
        }
    }
}
