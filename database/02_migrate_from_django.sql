/* =============================================================================
   One-time data migration: Django "Bank Digital Archive" (v5) -> v6 [arc] schema
   -----------------------------------------------------------------------------
   * Run in SSMS with Query > SQLCMD Mode switched ON (or with sqlcmd -i).
   * Target: a NEW database where 01_schema.sql has been run and nothing else
     (do not start the API against it before this script has run).
   * Source: the Django database (left untouched; only read).
   * Passwords keep working: the API verifies Django "pbkdf2_sha256$" hashes and
     re-hashes them on each user's first sign-in.
   * Files: copy  <django>/media/documents/*     -> the folder set in Storage:DocumentsPath
            copy  <django>/media/profile_pics/*  -> the folder set in Storage:AvatarsPath
     (or point those two settings at the old folders).
   ============================================================================= */
:setvar SourceDb "ArchiveDB"
:on error exit

SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

/* ---- 1. departments (creator filled in after users) ---------------------- */
SET IDENTITY_INSERT [arc].[Departments] ON;
INSERT INTO [arc].[Departments] ([Id],[Name],[Code],[Icon],[Color],[Description],[Head],[Email],[Phone],[Location],[Status],[IsActive],[CreatedAt],[UpdatedAt],[CreatedById])
SELECT d.id, LEFT(d.name,100), LEFT(NULLIF(d.code,''),20), COALESCE(NULLIF(d.icon,''),'fa-building'), LEFT(COALESCE(NULLIF(d.color,''),'#1a5c9e'),20),
       LEFT(d.description,1000), LEFT(d.head,100), LEFT(d.email,254), LEFT(d.phone,20), LEFT(d.location,200),
       COALESCE(NULLIF(d.status,''),'ACTIVE'), d.is_active, d.created_at, d.updated_at, NULL
FROM [$(SourceDb)].dbo.archive_app_department d;
SET IDENTITY_INSERT [arc].[Departments] OFF;

/* ---- 2. users + profiles ------------------------------------------------- */
SET IDENTITY_INSERT [arc].[Users] ON;
INSERT INTO [arc].[Users] ([Id],[UserName],[Email],[FirstName],[LastName],[PasswordHash],[IsActive],[IsSuperUser],[EmployeeId],[Phone],[Designation],
                           [DepartmentId],[AvatarPath],[MustChangePassword],[PasswordChangedAt],[ApprovedById],[ApprovedAt],[DateJoined],[LastLogin],[UpdatedAt])
SELECT u.id, u.username, COALESCE(u.email,''), COALESCE(u.first_name,''), COALESCE(u.last_name,''), u.password, u.is_active, u.is_superuser,
       LEFT(p.employee_id,30), LEFT(p.phone,20), LEFT(p.designation,100), p.department_id,
       CASE WHEN NULLIF(p.profile_picture,'') IS NULL THEN NULL
            WHEN CHARINDEX('/', p.profile_picture) = 0 THEN p.profile_picture
            ELSE RIGHT(p.profile_picture, CHARINDEX('/', REVERSE(p.profile_picture)) - 1) END,
       COALESCE(p.must_change_password, 0), p.password_changed_at, NULL,
       CASE WHEN p.user_id IS NULL OR (p.approved_at IS NULL AND u.is_active = 1) THEN u.date_joined ELSE p.approved_at END,
       u.date_joined, u.last_login, COALESCE(p.updated_at, u.date_joined)
FROM [$(SourceDb)].dbo.auth_user u
LEFT JOIN [$(SourceDb)].dbo.archive_app_userprofile p ON p.user_id = u.id;
SET IDENTITY_INSERT [arc].[Users] OFF;

UPDATE nu SET nu.[ApprovedById] = p.approved_by_id
FROM [arc].[Users] nu JOIN [$(SourceDb)].dbo.archive_app_userprofile p ON p.user_id = nu.[Id]
WHERE p.approved_by_id IS NOT NULL;

UPDATE nd SET nd.[CreatedById] = d.created_by_id
FROM [arc].[Departments] nd JOIN [$(SourceDb)].dbo.archive_app_department d ON d.id = nd.[Id]
WHERE d.created_by_id IS NOT NULL;

/* ---- 3. RBAC -------------------------------------------------------------- */
SET IDENTITY_INSERT [arc].[Roles] ON;
INSERT INTO [arc].[Roles] ([Id],[Code],[Name],[Description],[Level],[IsSystem],[IsActive],[CreatedAt],[UpdatedAt])
SELECT r.id, LEFT(r.code,40), LEFT(r.name,100), LEFT(r.description,500), r.level, r.is_system, r.is_active, r.created_at, r.updated_at
FROM [$(SourceDb)].dbo.archive_app_role r;
SET IDENTITY_INSERT [arc].[Roles] OFF;

SET IDENTITY_INSERT [arc].[Permissions] ON;
INSERT INTO [arc].[Permissions] ([Id],[Code],[ModuleCode],[Screen],[ActionCode],[Name],[SortOrder],[IsActive])
SELECT p.id, p.code, p.module_code, p.screen, p.action_code, LEFT(COALESCE(p.name, p.code),200), p.sort_order, p.is_active
FROM [$(SourceDb)].dbo.archive_app_permission p;
SET IDENTITY_INSERT [arc].[Permissions] OFF;

INSERT INTO [arc].[RolePermissions] ([RoleId],[PermissionId],[GrantedById],[GrantedAt])
SELECT rp.role_id, np.[Id], rp.granted_by_id, rp.granted_at
FROM [$(SourceDb)].dbo.archive_app_rolepermission rp
JOIN [$(SourceDb)].dbo.archive_app_permission op ON op.id = rp.permission_id
JOIN [arc].[Permissions] np ON np.[Code] = op.code;

INSERT INTO [arc].[UserRoles] ([UserId],[RoleId],[AssignedById],[AssignedAt],[ExpiresAt])
SELECT ur.user_id, ur.role_id, ur.assigned_by_id, ur.assigned_at, NULL
FROM [$(SourceDb)].dbo.archive_app_userrole ur;

/* ---- 4. categories, file types, folders ---------------------------------- */
SET IDENTITY_INSERT [arc].[DocumentCategories] ON;
INSERT INTO [arc].[DocumentCategories] ([Id],[Name],[CategoryType],[Icon],[Color],[Description],[IsActive],[CreatedAt],[UpdatedAt],[CreatedById])
SELECT c.id, LEFT(c.name,100), COALESCE(NULLIF(c.category_type,''),'OTHER'), COALESCE(NULLIF(c.icon,''),'fa-tag'),
       LEFT(COALESCE(NULLIF(c.color,''),'#4f46e5'),20), LEFT(c.description,1000), c.is_active, c.created_at, c.updated_at, c.created_by_id
FROM [$(SourceDb)].dbo.archive_app_documentcategory c;
SET IDENTITY_INSERT [arc].[DocumentCategories] OFF;

SET IDENTITY_INSERT [arc].[FileTypes] ON;
INSERT INTO [arc].[FileTypes] ([Id],[Name],[Extension],[Icon],[MimeType],[Description],[IsActive],[CreatedAt],[UpdatedAt],[CreatedById])
SELECT t.id, LEFT(t.name,50), LEFT(t.extension,10), COALESCE(NULLIF(t.icon,''),'fa-file'), LEFT(t.mime_type,100), LEFT(t.description,1000),
       t.is_active, t.created_at, t.updated_at, t.created_by_id
FROM [$(SourceDb)].dbo.archive_app_filetype t;
SET IDENTITY_INSERT [arc].[FileTypes] OFF;

SET IDENTITY_INSERT [arc].[Folders] ON;
INSERT INTO [arc].[Folders] ([Id],[Name],[Description],[Icon],[Color],[DepartmentId],[CategoryId],[ParentFolderId],[IsActive],[IsArchived],[CreatedAt],[UpdatedAt],[CreatedById])
SELECT f.id, LEFT(f.name,200), LEFT(f.description,1000), COALESCE(NULLIF(f.icon,''),'fa-folder'), LEFT(COALESCE(NULLIF(f.color,''),'#a16207'),20),
       f.department_id, f.category_id, f.parent_folder_id, f.is_active, f.is_archived, f.created_at, f.updated_at, f.created_by_id
FROM [$(SourceDb)].dbo.archive_app_folder f;
SET IDENTITY_INSERT [arc].[Folders] OFF;

/* ---- 5. documents ---------------------------------------------------------- */
SET IDENTITY_INSERT [arc].[Documents] ON;
INSERT INTO [arc].[Documents] ([Id],[Name],[FileType],[SizeBytes],[CategoryId],[DepartmentId],[FolderId],[Description],[StoredPath],[OriginalFileName],
                               [Sha256],[Status],[Version],[IsConfidential],[UploadedById],[ApprovedById],[ApprovedAt],[UploadedAt],[UpdatedAt],
                               [LastAccessed],[ViewCount],[DownloadCount])
SELECT d.id, LEFT(d.name,255), UPPER(LEFT(NULLIF(d.file_type,''),20)), COALESCE(d.size_bytes,0),
       COALESCE(d.category_obj_id, (SELECT TOP 1 c.id FROM [$(SourceDb)].dbo.archive_app_documentcategory c WHERE c.name = d.category)),
       d.department_id, d.folder_id, LEFT(d.data,4000),
       CASE WHEN NULLIF(d.[file],'') IS NULL THEN NULL
            WHEN d.[file] LIKE 'documents/%' THEN SUBSTRING(d.[file], 11, 400)
            ELSE LEFT(d.[file],400) END,
       CASE WHEN NULLIF(d.[file],'') IS NULL THEN NULL ELSE LEFT(RIGHT(d.[file], CHARINDEX('/', REVERSE('/' + d.[file])) - 1),255) END,
       NULL, COALESCE(NULLIF(d.status,''),'DRAFT'), COALESCE(d.version,1), d.is_confidential, d.uploaded_by_id, d.approved_by_id,
       CASE WHEN d.status = 'APPROVED' THEN d.updated_at END, d.uploaded_at, d.updated_at, d.last_accessed,
       COALESCE(d.view_count,0), COALESCE(d.download_count,0)
FROM [$(SourceDb)].dbo.archive_app_document d;
SET IDENTITY_INSERT [arc].[Documents] OFF;

/* ---- 6. notifications and logs -------------------------------------------- */
SET IDENTITY_INSERT [arc].[Notifications] ON;
INSERT INTO [arc].[Notifications] ([Id],[UserId],[Message],[Type],[IsRead],[Link],[CreatedAt],[ReadAt])
SELECT n.id, n.user_id, LEFT(n.message,1000), COALESCE(NULLIF(n.notification_type,''),'INFO'), n.is_read,
       LEFT(REPLACE(REPLACE(n.link,'/settings/','/account'),'/parameter/','/master-data'),300), n.created_at, n.read_at
FROM [$(SourceDb)].dbo.archive_app_notification n;
SET IDENTITY_INSERT [arc].[Notifications] OFF;

SET IDENTITY_INSERT [arc].[AuditLogs] ON;
INSERT INTO [arc].[AuditLogs] ([Id],[UserId],[UserName],[Action],[Module],[EntityName],[EntityId],[EntityLabel],[Description],[ChangesJson],
                               [Status],[IpAddress],[UserAgent],[RequestMethod],[RequestPath],[CreatedAt])
SELECT a.id, a.user_id, COALESCE(a.username,''), a.action, COALESCE(a.module,''), NULLIF(a.model_name,''), a.object_id, NULLIF(LEFT(a.object_repr,255),''),
       LEFT(a.description,2000), CASE WHEN a.changes IN ('{}','') THEN NULL ELSE a.changes END, COALESCE(NULLIF(a.status,''),'SUCCESS'),
       a.ip_address, LEFT(a.user_agent,500), NULLIF(a.request_method,''), NULLIF(LEFT(a.request_path,500),''), a.created_at
FROM [$(SourceDb)].dbo.archive_app_auditlog a;
SET IDENTITY_INSERT [arc].[AuditLogs] OFF;

SET IDENTITY_INSERT [arc].[LoginLogs] ON;
INSERT INTO [arc].[LoginLogs] ([Id],[UserId],[UserName],[Event],[Reason],[IpAddress],[UserAgent],[Browser],[Os],[Device],[SessionId],[CreatedAt])
SELECT l.id, l.user_id, l.username, l.event, NULLIF(LEFT(l.reason,255),''), l.ip_address, LEFT(l.user_agent,500), NULLIF(l.browser,''),
       NULLIF(l.os,''), NULLIF(l.device,''), NULL, l.created_at
FROM [$(SourceDb)].dbo.archive_app_loginlog l;
SET IDENTITY_INSERT [arc].[LoginLogs] OFF;

COMMIT TRANSACTION;

/* ---- 7. summary ------------------------------------------------------------- */
SELECT 'Users' AS [Table], COUNT(*) AS [Rows] FROM [arc].[Users]
UNION ALL SELECT 'Roles', COUNT(*) FROM [arc].[Roles]
UNION ALL SELECT 'RolePermissions', COUNT(*) FROM [arc].[RolePermissions]
UNION ALL SELECT 'UserRoles', COUNT(*) FROM [arc].[UserRoles]
UNION ALL SELECT 'Departments', COUNT(*) FROM [arc].[Departments]
UNION ALL SELECT 'Folders', COUNT(*) FROM [arc].[Folders]
UNION ALL SELECT 'Documents', COUNT(*) FROM [arc].[Documents]
UNION ALL SELECT 'AuditLogs', COUNT(*) FROM [arc].[AuditLogs]
UNION ALL SELECT 'LoginLogs', COUNT(*) FROM [arc].[LoginLogs];
