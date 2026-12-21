using BankArchive.Api.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace BankArchive.Api.Data;

/// <summary>
/// SQL Server mapping. Every table lives in the [arc] schema; database/01_schema.sql is the same model as a script.
/// Foreign keys use NO ACTION (SQL Server forbids multiple cascade paths); the API enforces "only delete empty"
/// rules and clears user references itself before deleting a user.
/// </summary>
public class ArchiveDbContext(DbContextOptions<ArchiveDbContext> options) : DbContext(options)
{
    public const string Schema = "arc";

    public DbSet<User> Users => Set<User>();
    public DbSet<Role> Roles => Set<Role>();
    public DbSet<Permission> Permissions => Set<Permission>();
    public DbSet<RolePermission> RolePermissions => Set<RolePermission>();
    public DbSet<UserRole> UserRoles => Set<UserRole>();
    public DbSet<UserSession> UserSessions => Set<UserSession>();
    public DbSet<Department> Departments => Set<Department>();
    public DbSet<DocumentCategory> Categories => Set<DocumentCategory>();
    public DbSet<FileType> FileTypes => Set<FileType>();
    public DbSet<Folder> Folders => Set<Folder>();
    public DbSet<Document> Documents => Set<Document>();
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<LoginLog> LoginLogs => Set<LoginLog>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.HasDefaultSchema(Schema);

        b.Entity<User>(e =>
        {
            e.ToTable("Users");
            e.Property(x => x.UserName).HasMaxLength(150).IsRequired();
            e.HasIndex(x => x.UserName).IsUnique();
            e.Property(x => x.Email).HasMaxLength(254).IsRequired();
            e.HasIndex(x => x.Email);
            e.Property(x => x.FirstName).HasMaxLength(150).IsRequired();
            e.Property(x => x.LastName).HasMaxLength(150).IsRequired();
            e.Property(x => x.PasswordHash).HasMaxLength(256).IsRequired();
            e.Property(x => x.EmployeeId).HasMaxLength(30);
            e.Property(x => x.Phone).HasMaxLength(20);
            e.Property(x => x.Designation).HasMaxLength(100);
            e.Property(x => x.AvatarPath).HasMaxLength(260);
            e.HasOne(x => x.Department).WithMany().HasForeignKey(x => x.DepartmentId).OnDelete(DeleteBehavior.NoAction);
            e.HasOne<User>().WithMany().HasForeignKey(x => x.ApprovedById).OnDelete(DeleteBehavior.NoAction);
        });

        b.Entity<Role>(e =>
        {
            e.ToTable("Roles");
            e.Property(x => x.Code).HasMaxLength(40).IsRequired();
            e.HasIndex(x => x.Code).IsUnique();
            e.Property(x => x.Name).HasMaxLength(100).IsRequired();
            e.HasIndex(x => x.Name).IsUnique();
            e.Property(x => x.Description).HasMaxLength(500);
        });

        b.Entity<Permission>(e =>
        {
            e.ToTable("Permissions");
            e.Property(x => x.Code).HasMaxLength(100).IsRequired();
            e.HasIndex(x => x.Code).IsUnique();
            e.Property(x => x.ModuleCode).HasMaxLength(20).IsRequired();
            e.Property(x => x.Screen).HasMaxLength(50).IsRequired();
            e.Property(x => x.ActionCode).HasMaxLength(30).IsRequired();
            e.Property(x => x.Name).HasMaxLength(200).IsRequired();
        });

        b.Entity<RolePermission>(e =>
        {
            e.ToTable("RolePermissions");
            e.HasIndex(x => new { x.RoleId, x.PermissionId }).IsUnique();
            e.HasOne(x => x.Role).WithMany(r => r.RolePermissions).HasForeignKey(x => x.RoleId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Permission).WithMany().HasForeignKey(x => x.PermissionId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<User>().WithMany().HasForeignKey(x => x.GrantedById).OnDelete(DeleteBehavior.NoAction);
        });

        b.Entity<UserRole>(e =>
        {
            e.ToTable("UserRoles");
            e.HasIndex(x => new { x.UserId, x.RoleId }).IsUnique();
            e.HasOne(x => x.User).WithMany(u => u.UserRoles).HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Role).WithMany(r => r.UserRoles).HasForeignKey(x => x.RoleId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.AssignedBy).WithMany().HasForeignKey(x => x.AssignedById).OnDelete(DeleteBehavior.NoAction);
        });

        b.Entity<UserSession>(e =>
        {
            e.ToTable("UserSessions");
            e.Property(x => x.Id).ValueGeneratedNever();
            e.Property(x => x.RevokedReason).HasMaxLength(100);
            e.Property(x => x.IpAddress).HasMaxLength(45);
            e.Property(x => x.UserAgent).HasMaxLength(500);
            e.Property(x => x.Browser).HasMaxLength(60);
            e.Property(x => x.Os).HasMaxLength(60);
            e.Property(x => x.Device).HasMaxLength(20);
            e.HasIndex(x => new { x.UserId, x.RevokedAt });
            e.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        b.Entity<Department>(e =>
        {
            e.ToTable("Departments");
            e.Property(x => x.Name).HasMaxLength(100).IsRequired();
            e.HasIndex(x => x.Name).IsUnique();
            e.Property(x => x.Code).HasMaxLength(20);
            e.Property(x => x.Icon).HasMaxLength(50).IsRequired();
            e.Property(x => x.Color).HasMaxLength(20).IsRequired();
            e.Property(x => x.Description).HasMaxLength(1000);
            e.Property(x => x.Head).HasMaxLength(100);
            e.Property(x => x.Email).HasMaxLength(254);
            e.Property(x => x.Phone).HasMaxLength(20);
            e.Property(x => x.Location).HasMaxLength(200);
            e.Property(x => x.Status).HasMaxLength(20).IsRequired();
            e.HasOne<User>().WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.NoAction);
        });

        b.Entity<DocumentCategory>(e =>
        {
            e.ToTable("DocumentCategories");
            e.Property(x => x.Name).HasMaxLength(100).IsRequired();
            e.HasIndex(x => x.Name).IsUnique();
            e.Property(x => x.CategoryType).HasMaxLength(20).IsRequired();
            e.Property(x => x.Icon).HasMaxLength(50).IsRequired();
            e.Property(x => x.Color).HasMaxLength(20).IsRequired();
            e.Property(x => x.Description).HasMaxLength(1000);
            e.HasOne<User>().WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.NoAction);
        });

        b.Entity<FileType>(e =>
        {
            e.ToTable("FileTypes");
            e.Property(x => x.Name).HasMaxLength(50).IsRequired();
            e.HasIndex(x => x.Name).IsUnique();
            e.Property(x => x.Extension).HasMaxLength(10);
            e.Property(x => x.Icon).HasMaxLength(50).IsRequired();
            e.Property(x => x.MimeType).HasMaxLength(100);
            e.Property(x => x.Description).HasMaxLength(1000);
            e.HasOne<User>().WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.NoAction);
        });

        b.Entity<Folder>(e =>
        {
            e.ToTable("Folders");
            e.Property(x => x.Name).HasMaxLength(200).IsRequired();
            e.Property(x => x.Description).HasMaxLength(1000);
            e.Property(x => x.Icon).HasMaxLength(50).IsRequired();
            e.Property(x => x.Color).HasMaxLength(20).IsRequired();
            // No filter: SQL Server then treats NULL parents as equal, so root folder names are unique per department.
            e.HasIndex(x => new { x.DepartmentId, x.ParentFolderId, x.Name }).IsUnique().HasFilter(null);
            e.HasOne(x => x.Department).WithMany().HasForeignKey(x => x.DepartmentId).OnDelete(DeleteBehavior.NoAction);
            e.HasOne(x => x.Category).WithMany().HasForeignKey(x => x.CategoryId).OnDelete(DeleteBehavior.NoAction);
            e.HasOne(x => x.ParentFolder).WithMany(x => x.SubFolders).HasForeignKey(x => x.ParentFolderId).OnDelete(DeleteBehavior.NoAction);
            e.HasOne(x => x.CreatedBy).WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.NoAction);
        });

        b.Entity<Document>(e =>
        {
            e.ToTable("Documents");
            e.Property(x => x.Name).HasMaxLength(255).IsRequired();
            e.Property(x => x.FileType).HasMaxLength(20);
            e.Property(x => x.Description).HasMaxLength(4000);
            e.Property(x => x.StoredPath).HasMaxLength(400);
            e.Property(x => x.OriginalFileName).HasMaxLength(255);
            e.Property(x => x.Sha256).HasMaxLength(64);
            e.Property(x => x.Status).HasMaxLength(20).IsRequired();
            e.HasIndex(x => new { x.DepartmentId, x.CategoryId });
            e.HasIndex(x => x.UploadedAt);
            e.HasIndex(x => x.Status);
            e.HasIndex(x => x.FolderId);
            e.HasOne(x => x.Department).WithMany().HasForeignKey(x => x.DepartmentId).OnDelete(DeleteBehavior.NoAction);
            e.HasOne(x => x.Category).WithMany().HasForeignKey(x => x.CategoryId).OnDelete(DeleteBehavior.NoAction);
            e.HasOne(x => x.Folder).WithMany(f => f.Documents).HasForeignKey(x => x.FolderId).OnDelete(DeleteBehavior.NoAction);
            e.HasOne(x => x.UploadedBy).WithMany().HasForeignKey(x => x.UploadedById).OnDelete(DeleteBehavior.NoAction);
            e.HasOne(x => x.ApprovedBy).WithMany().HasForeignKey(x => x.ApprovedById).OnDelete(DeleteBehavior.NoAction);
        });

        b.Entity<Notification>(e =>
        {
            e.ToTable("Notifications");
            e.Property(x => x.Message).HasMaxLength(1000).IsRequired();
            e.Property(x => x.Type).HasMaxLength(20).IsRequired();
            e.Property(x => x.Link).HasMaxLength(300);
            e.HasIndex(x => new { x.UserId, x.IsRead });
            e.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        b.Entity<AuditLog>(e =>
        {
            e.ToTable("AuditLogs");
            e.Property(x => x.UserName).HasMaxLength(150).IsRequired();
            e.Property(x => x.Action).HasMaxLength(30).IsRequired();
            e.Property(x => x.Module).HasMaxLength(50).IsRequired();
            e.Property(x => x.EntityName).HasMaxLength(100);
            e.Property(x => x.EntityLabel).HasMaxLength(255);
            e.Property(x => x.Description).HasMaxLength(2000);
            e.Property(x => x.Status).HasMaxLength(10).IsRequired();
            e.Property(x => x.IpAddress).HasMaxLength(45);
            e.Property(x => x.UserAgent).HasMaxLength(500);
            e.Property(x => x.RequestMethod).HasMaxLength(10);
            e.Property(x => x.RequestPath).HasMaxLength(500);
            e.HasIndex(x => x.CreatedAt);
            e.HasIndex(x => new { x.UserId, x.Action });
            e.HasIndex(x => x.Module);
            e.HasIndex(x => new { x.EntityName, x.EntityId });
            e.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.NoAction);
        });

        b.Entity<LoginLog>(e =>
        {
            e.ToTable("LoginLogs");
            e.Property(x => x.UserName).HasMaxLength(150).IsRequired();
            e.Property(x => x.Event).HasMaxLength(20).IsRequired();
            e.Property(x => x.Reason).HasMaxLength(255);
            e.Property(x => x.IpAddress).HasMaxLength(45);
            e.Property(x => x.UserAgent).HasMaxLength(500);
            e.Property(x => x.Browser).HasMaxLength(60);
            e.Property(x => x.Os).HasMaxLength(60);
            e.Property(x => x.Device).HasMaxLength(20);
            e.HasIndex(x => x.CreatedAt);
            e.HasIndex(x => new { x.UserName, x.Event, x.CreatedAt });
            e.HasIndex(x => new { x.IpAddress, x.CreatedAt });
            e.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.NoAction);
        });

        // All timestamps are stored as UTC (datetime2) and read back as DateTimeKind.Utc,
        // so the JSON sent to the browser carries a trailing "Z".
        var utc = new ValueConverter<DateTime, DateTime>(v => v, v => DateTime.SpecifyKind(v, DateTimeKind.Utc));
        var utcNullable = new ValueConverter<DateTime?, DateTime?>(
            v => v, v => v.HasValue ? DateTime.SpecifyKind(v.Value, DateTimeKind.Utc) : v);
        foreach (var entity in b.Model.GetEntityTypes())
        {
            foreach (var p in entity.GetProperties())
            {
                if (p.ClrType == typeof(DateTime)) p.SetValueConverter(utc);
                else if (p.ClrType == typeof(DateTime?)) p.SetValueConverter(utcNullable);
            }
        }
    }
}
