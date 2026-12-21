using BankArchive.Api.Data;
using BankArchive.Api.Domain;
using BankArchive.Api.Security;
using Microsoft.EntityFrameworkCore;

namespace BankArchive.Api.Services;

/// <summary>
/// Row-level access (data scope):
///  * without ARC.DOCUMENTS.VIEW_ALL a user only sees records of their own department
///    (no department assigned = nothing visible until an administrator assigns one);
///  * without ARC.DOCUMENTS.VIEW_CONFIDENTIAL confidential documents stay hidden, except the user's own uploads.
/// </summary>
public sealed class AccessScope(ArchiveDbContext db, ICurrentUser current)
{
    public bool IsGlobal => current.Has("ARC.DOCUMENTS.VIEW_ALL");

    private int OwnDepartment => current.DepartmentId ?? -1;

    public IQueryable<Department> Departments()
    {
        var q = db.Departments.Where(d => d.IsActive);
        if (IsGlobal) return q;
        var own = OwnDepartment;
        return q.Where(d => d.Id == own);
    }

    public IQueryable<Folder> Folders()
    {
        var q = db.Folders.Where(f => f.IsActive);
        if (IsGlobal) return q;
        var own = OwnDepartment;
        return q.Where(f => f.DepartmentId == own);
    }

    public IQueryable<Document> Documents()
    {
        IQueryable<Document> q = db.Documents;
        if (!IsGlobal)
        {
            var own = OwnDepartment;
            q = q.Where(d => d.DepartmentId == own);
        }
        if (!current.Has("ARC.DOCUMENTS.VIEW_CONFIDENTIAL"))
        {
            var me = current.Id;
            q = q.Where(d => !d.IsConfidential || d.UploadedById == me);
        }
        return q;
    }

    public Task<bool> CanAccessDocumentAsync(int id) => Documents().AnyAsync(d => d.Id == id);
    public Task<bool> CanAccessFolderAsync(int id) => Folders().AnyAsync(f => f.Id == id);

    /// <summary>Explanation shown when the user's view is restricted.</summary>
    public string? Notice()
    {
        if (IsGlobal) return null;
        var dept = current.User.Department;
        return dept == null
            ? "Your account is not assigned to a department yet, so no records are visible. Please contact your system administrator."
            : $"Showing records for your department: {dept.Name}.";
    }
}
