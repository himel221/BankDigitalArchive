namespace BankArchive.Api.Domain;

// ============================================================================
// Security: users, roles, permissions, sessions
// ============================================================================
public class User
{
    public int Id { get; set; }
    public string UserName { get; set; } = "";
    public string Email { get; set; } = "";
    public string FirstName { get; set; } = "";
    public string LastName { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public bool IsActive { get; set; } = true;
    /// <summary>Break-glass account: always holds every permission.</summary>
    public bool IsSuperUser { get; set; }

    public string? EmployeeId { get; set; }
    public string? Phone { get; set; }
    public string? Designation { get; set; }
    public int? DepartmentId { get; set; }
    public Department? Department { get; set; }
    public string? AvatarPath { get; set; }

    public bool MustChangePassword { get; set; }
    public DateTime? PasswordChangedAt { get; set; }
    public int? ApprovedById { get; set; }
    public DateTime? ApprovedAt { get; set; }
    public DateTime DateJoined { get; set; } = DateTime.UtcNow;
    public DateTime? LastLogin { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public ICollection<UserRole> UserRoles { get; set; } = new List<UserRole>();

    public string FullName => $"{FirstName} {LastName}".Trim();
    public string DisplayName => string.IsNullOrWhiteSpace(FullName) ? UserName : FullName;
    public bool IsPendingApproval => !IsActive && ApprovedAt == null;
    public string StatusLabel => IsActive ? "Active" : ApprovedAt == null ? "Pending" : "Deactivated";
}

/// <summary>A named set of permissions. A user's access is the union of their active, unexpired roles.</summary>
public class Role
{
    public int Id { get; set; }
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string? Description { get; set; }
    /// <summary>Higher level = more privileged (ordering only).</summary>
    public int Level { get; set; } = 10;
    /// <summary>System roles cannot be deleted.</summary>
    public bool IsSystem { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public ICollection<RolePermission> RolePermissions { get; set; } = new List<RolePermission>();
    public ICollection<UserRole> UserRoles { get; set; } = new List<UserRole>();
}

/// <summary>One right, MODULE.SCREEN.ACTION. Rows are synchronised from PermissionRegistry at start-up.</summary>
public class Permission
{
    public int Id { get; set; }
    public string Code { get; set; } = "";
    public string ModuleCode { get; set; } = "";
    public string Screen { get; set; } = "";
    public string ActionCode { get; set; } = "";
    public string Name { get; set; } = "";
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}

public class RolePermission
{
    public int Id { get; set; }
    public int RoleId { get; set; }
    public Role Role { get; set; } = null!;
    public int PermissionId { get; set; }
    public Permission Permission { get; set; } = null!;
    public int? GrantedById { get; set; }
    public DateTime GrantedAt { get; set; } = DateTime.UtcNow;
}

public class UserRole
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public User User { get; set; } = null!;
    public int RoleId { get; set; }
    public Role Role { get; set; } = null!;
    public int? AssignedById { get; set; }
    public User? AssignedBy { get; set; }
    public DateTime AssignedAt { get; set; } = DateTime.UtcNow;
    /// <summary>Time-bound access: the role stops counting after this moment (UTC). Null = permanent.</summary>
    public DateTime? ExpiresAt { get; set; }
}

/// <summary>Server-side session behind every JWT: lets administrators end sessions and enforces the idle timeout.</summary>
public class UserSession
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public int UserId { get; set; }
    public User User { get; set; } = null!;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime LastActivityAt { get; set; } = DateTime.UtcNow;
    public DateTime ExpiresAt { get; set; }
    public DateTime? RevokedAt { get; set; }
    public string? RevokedReason { get; set; }
    public string? IpAddress { get; set; }
    public string? UserAgent { get; set; }
    public string? Browser { get; set; }
    public string? Os { get; set; }
    public string? Device { get; set; }
    public bool Persistent { get; set; }
}

// ============================================================================
// Master data
// ============================================================================
public class Department
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string? Code { get; set; }
    public string Icon { get; set; } = "fa-building";
    public string Color { get; set; } = "#1a5c9e";
    public string? Description { get; set; }
    public string? Head { get; set; }
    public string? Email { get; set; }
    public string? Phone { get; set; }
    public string? Location { get; set; }
    public string Status { get; set; } = "ACTIVE";
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public int? CreatedById { get; set; }
}

public class DocumentCategory
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string CategoryType { get; set; } = "OTHER";
    public string Icon { get; set; } = "fa-tag";
    public string Color { get; set; } = "#4f46e5";
    public string? Description { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public int? CreatedById { get; set; }
}

public class FileType
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string? Extension { get; set; }
    public string Icon { get; set; } = "fa-file";
    public string? MimeType { get; set; }
    public string? Description { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public int? CreatedById { get; set; }
}

// ============================================================================
// Records
// ============================================================================
public class Folder
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string? Description { get; set; }
    public string Icon { get; set; } = "fa-folder";
    public string Color { get; set; } = "#a16207";
    public int DepartmentId { get; set; }
    public Department Department { get; set; } = null!;
    public int? CategoryId { get; set; }
    public DocumentCategory? Category { get; set; }
    public int? ParentFolderId { get; set; }
    public Folder? ParentFolder { get; set; }
    public bool IsActive { get; set; } = true;
    public bool IsArchived { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public int? CreatedById { get; set; }
    public User? CreatedBy { get; set; }

    public ICollection<Folder> SubFolders { get; set; } = new List<Folder>();
    public ICollection<Document> Documents { get; set; } = new List<Document>();
}

public class Document
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    /// <summary>Upper-case extension, e.g. PDF.</summary>
    public string? FileType { get; set; }
    public long SizeBytes { get; set; }
    public int? CategoryId { get; set; }
    public DocumentCategory? Category { get; set; }
    public int? DepartmentId { get; set; }
    public Department? Department { get; set; }
    public int? FolderId { get; set; }
    public Folder? Folder { get; set; }
    public string? Description { get; set; }
    /// <summary>Path relative to Storage:DocumentsPath. Never served directly.</summary>
    public string? StoredPath { get; set; }
    public string? OriginalFileName { get; set; }
    /// <summary>SHA-256 of the file at upload time (integrity evidence).</summary>
    public string? Sha256 { get; set; }
    public string Status { get; set; } = DocumentStatus.Draft;
    public int Version { get; set; } = 1;
    public bool IsConfidential { get; set; }
    public int? UploadedById { get; set; }
    public User? UploadedBy { get; set; }
    public int? ApprovedById { get; set; }
    public User? ApprovedBy { get; set; }
    public DateTime? ApprovedAt { get; set; }
    public DateTime UploadedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? LastAccessed { get; set; }
    public int ViewCount { get; set; }
    public int DownloadCount { get; set; }

    public string Extension
    {
        get
        {
            var source = !string.IsNullOrEmpty(StoredPath) ? StoredPath : Name;
            var dot = source.LastIndexOf('.');
            return dot >= 0 && dot < source.Length - 1 ? source[(dot + 1)..].ToLowerInvariant() : "";
        }
    }
}

public class Notification
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public User User { get; set; } = null!;
    public string Message { get; set; } = "";
    public string Type { get; set; } = NotificationType.Info;
    public bool IsRead { get; set; }
    public string? Link { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ReadAt { get; set; }
}

// ============================================================================
// Audit
// ============================================================================
/// <summary>Immutable trail of every significant user action.</summary>
public class AuditLog
{
    public long Id { get; set; }
    public int? UserId { get; set; }
    public User? User { get; set; }
    /// <summary>Snapshot, kept if the user is deleted.</summary>
    public string UserName { get; set; } = "";
    public string Action { get; set; } = "";
    public string Module { get; set; } = "";
    public string? EntityName { get; set; }
    public int? EntityId { get; set; }
    public string? EntityLabel { get; set; }
    public string? Description { get; set; }
    public string? ChangesJson { get; set; }
    public string Status { get; set; } = "SUCCESS";
    public string? IpAddress { get; set; }
    public string? UserAgent { get; set; }
    public string? RequestMethod { get; set; }
    public string? RequestPath { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Authentication events: logins, failures, lockouts, logouts, timeouts.</summary>
public class LoginLog
{
    public long Id { get; set; }
    public int? UserId { get; set; }
    public User? User { get; set; }
    public string UserName { get; set; } = "";
    public string Event { get; set; } = "";
    public string? Reason { get; set; }
    public string? IpAddress { get; set; }
    public string? UserAgent { get; set; }
    public string? Browser { get; set; }
    public string? Os { get; set; }
    public string? Device { get; set; }
    public Guid? SessionId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
