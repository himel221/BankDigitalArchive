/* =============================================================================
   Bank Digital Archive v6 - SQL Server schema  (same model as ArchiveDbContext)
   -----------------------------------------------------------------------------
   Run against an EMPTY database, e.g.:
       CREATE DATABASE BankArchiveDB;   -- then select it and run this file
   The API can also create this schema itself (Database:EnsureCreated = true).
   Permissions, default roles, master data and the first administrator are
   written by the API at start-up (DbSeeder), so this script holds no data.
   ============================================================================= */
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
GO
IF SCHEMA_ID(N'arc') IS NULL EXEC(N'CREATE SCHEMA [arc]');
GO
BEGIN TRANSACTION;

/* ------------------------------------------------------------- master data */
CREATE TABLE [arc].[Departments] (
    [Id]          INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_Departments] PRIMARY KEY,
    [Name]        NVARCHAR(100)  NOT NULL,
    [Code]        NVARCHAR(20)   NULL,
    [Icon]        NVARCHAR(50)   NOT NULL,
    [Color]       NVARCHAR(20)   NOT NULL,
    [Description] NVARCHAR(1000) NULL,
    [Head]        NVARCHAR(100)  NULL,
    [Email]       NVARCHAR(254)  NULL,
    [Phone]       NVARCHAR(20)   NULL,
    [Location]    NVARCHAR(200)  NULL,
    [Status]      NVARCHAR(20)   NOT NULL,
    [IsActive]    BIT            NOT NULL,
    [CreatedAt]   DATETIME2      NOT NULL,
    [UpdatedAt]   DATETIME2      NOT NULL,
    [CreatedById] INT            NULL
);
CREATE UNIQUE INDEX [IX_Departments_Name] ON [arc].[Departments]([Name]);
CREATE INDEX [IX_Departments_CreatedById] ON [arc].[Departments]([CreatedById]);

/* ------------------------------------------------------------- security */
CREATE TABLE [arc].[Users] (
    [Id]                 INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_Users] PRIMARY KEY,
    [UserName]           NVARCHAR(150) NOT NULL,
    [Email]              NVARCHAR(254) NOT NULL,
    [FirstName]          NVARCHAR(150) NOT NULL,
    [LastName]           NVARCHAR(150) NOT NULL,
    [PasswordHash]       NVARCHAR(256) NOT NULL,
    [IsActive]           BIT           NOT NULL,
    [IsSuperUser]        BIT           NOT NULL,
    [EmployeeId]         NVARCHAR(30)  NULL,
    [Phone]              NVARCHAR(20)  NULL,
    [Designation]        NVARCHAR(100) NULL,
    [DepartmentId]       INT           NULL,
    [AvatarPath]         NVARCHAR(260) NULL,
    [MustChangePassword] BIT           NOT NULL,
    [PasswordChangedAt]  DATETIME2     NULL,
    [ApprovedById]       INT           NULL,
    [ApprovedAt]         DATETIME2     NULL,
    [DateJoined]         DATETIME2     NOT NULL,
    [LastLogin]          DATETIME2     NULL,
    [UpdatedAt]          DATETIME2     NOT NULL,
    CONSTRAINT [FK_Users_Departments_DepartmentId] FOREIGN KEY ([DepartmentId]) REFERENCES [arc].[Departments]([Id]),
    CONSTRAINT [FK_Users_Users_ApprovedById] FOREIGN KEY ([ApprovedById]) REFERENCES [arc].[Users]([Id])
);
CREATE UNIQUE INDEX [IX_Users_UserName] ON [arc].[Users]([UserName]);
CREATE INDEX [IX_Users_Email] ON [arc].[Users]([Email]);
CREATE INDEX [IX_Users_DepartmentId] ON [arc].[Users]([DepartmentId]);
CREATE INDEX [IX_Users_ApprovedById] ON [arc].[Users]([ApprovedById]);

ALTER TABLE [arc].[Departments] ADD CONSTRAINT [FK_Departments_Users_CreatedById]
    FOREIGN KEY ([CreatedById]) REFERENCES [arc].[Users]([Id]);

CREATE TABLE [arc].[Roles] (
    [Id]          INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_Roles] PRIMARY KEY,
    [Code]        NVARCHAR(40)  NOT NULL,
    [Name]        NVARCHAR(100) NOT NULL,
    [Description] NVARCHAR(500) NULL,
    [Level]       INT           NOT NULL,
    [IsSystem]    BIT           NOT NULL,
    [IsActive]    BIT           NOT NULL,
    [CreatedAt]   DATETIME2     NOT NULL,
    [UpdatedAt]   DATETIME2     NOT NULL
);
CREATE UNIQUE INDEX [IX_Roles_Code] ON [arc].[Roles]([Code]);
CREATE UNIQUE INDEX [IX_Roles_Name] ON [arc].[Roles]([Name]);

CREATE TABLE [arc].[Permissions] (
    [Id]         INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_Permissions] PRIMARY KEY,
    [Code]       NVARCHAR(100) NOT NULL,
    [ModuleCode] NVARCHAR(20)  NOT NULL,
    [Screen]     NVARCHAR(50)  NOT NULL,
    [ActionCode] NVARCHAR(30)  NOT NULL,
    [Name]       NVARCHAR(200) NOT NULL,
    [SortOrder]  INT           NOT NULL,
    [IsActive]   BIT           NOT NULL
);
CREATE UNIQUE INDEX [IX_Permissions_Code] ON [arc].[Permissions]([Code]);

CREATE TABLE [arc].[RolePermissions] (
    [Id]           INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_RolePermissions] PRIMARY KEY,
    [RoleId]       INT       NOT NULL,
    [PermissionId] INT       NOT NULL,
    [GrantedById]  INT       NULL,
    [GrantedAt]    DATETIME2 NOT NULL,
    CONSTRAINT [FK_RolePermissions_Roles_RoleId] FOREIGN KEY ([RoleId]) REFERENCES [arc].[Roles]([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_RolePermissions_Permissions_PermissionId] FOREIGN KEY ([PermissionId]) REFERENCES [arc].[Permissions]([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_RolePermissions_Users_GrantedById] FOREIGN KEY ([GrantedById]) REFERENCES [arc].[Users]([Id])
);
CREATE UNIQUE INDEX [IX_RolePermissions_RoleId_PermissionId] ON [arc].[RolePermissions]([RoleId], [PermissionId]);
CREATE INDEX [IX_RolePermissions_PermissionId] ON [arc].[RolePermissions]([PermissionId]);
CREATE INDEX [IX_RolePermissions_GrantedById] ON [arc].[RolePermissions]([GrantedById]);

CREATE TABLE [arc].[UserRoles] (
    [Id]           INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_UserRoles] PRIMARY KEY,
    [UserId]       INT       NOT NULL,
    [RoleId]       INT       NOT NULL,
    [AssignedById] INT       NULL,
    [AssignedAt]   DATETIME2 NOT NULL,
    [ExpiresAt]    DATETIME2 NULL,
    CONSTRAINT [FK_UserRoles_Users_UserId] FOREIGN KEY ([UserId]) REFERENCES [arc].[Users]([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_UserRoles_Roles_RoleId] FOREIGN KEY ([RoleId]) REFERENCES [arc].[Roles]([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_UserRoles_Users_AssignedById] FOREIGN KEY ([AssignedById]) REFERENCES [arc].[Users]([Id])
);
CREATE UNIQUE INDEX [IX_UserRoles_UserId_RoleId] ON [arc].[UserRoles]([UserId], [RoleId]);
CREATE INDEX [IX_UserRoles_RoleId] ON [arc].[UserRoles]([RoleId]);
CREATE INDEX [IX_UserRoles_AssignedById] ON [arc].[UserRoles]([AssignedById]);

CREATE TABLE [arc].[UserSessions] (
    [Id]             UNIQUEIDENTIFIER NOT NULL CONSTRAINT [PK_UserSessions] PRIMARY KEY,
    [UserId]         INT           NOT NULL,
    [CreatedAt]      DATETIME2     NOT NULL,
    [LastActivityAt] DATETIME2     NOT NULL,
    [ExpiresAt]      DATETIME2     NOT NULL,
    [RevokedAt]      DATETIME2     NULL,
    [RevokedReason]  NVARCHAR(100) NULL,
    [IpAddress]      NVARCHAR(45)  NULL,
    [UserAgent]      NVARCHAR(500) NULL,
    [Browser]        NVARCHAR(60)  NULL,
    [Os]             NVARCHAR(60)  NULL,
    [Device]         NVARCHAR(20)  NULL,
    [Persistent]     BIT           NOT NULL,
    CONSTRAINT [FK_UserSessions_Users_UserId] FOREIGN KEY ([UserId]) REFERENCES [arc].[Users]([Id]) ON DELETE CASCADE
);
CREATE INDEX [IX_UserSessions_UserId_RevokedAt] ON [arc].[UserSessions]([UserId], [RevokedAt]);

/* ------------------------------------------------------------- master data (cont.) */
CREATE TABLE [arc].[DocumentCategories] (
    [Id]           INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_DocumentCategories] PRIMARY KEY,
    [Name]         NVARCHAR(100)  NOT NULL,
    [CategoryType] NVARCHAR(20)   NOT NULL,
    [Icon]         NVARCHAR(50)   NOT NULL,
    [Color]        NVARCHAR(20)   NOT NULL,
    [Description]  NVARCHAR(1000) NULL,
    [IsActive]     BIT            NOT NULL,
    [CreatedAt]    DATETIME2      NOT NULL,
    [UpdatedAt]    DATETIME2      NOT NULL,
    [CreatedById]  INT            NULL,
    CONSTRAINT [FK_DocumentCategories_Users_CreatedById] FOREIGN KEY ([CreatedById]) REFERENCES [arc].[Users]([Id])
);
CREATE UNIQUE INDEX [IX_DocumentCategories_Name] ON [arc].[DocumentCategories]([Name]);
CREATE INDEX [IX_DocumentCategories_CreatedById] ON [arc].[DocumentCategories]([CreatedById]);

CREATE TABLE [arc].[FileTypes] (
    [Id]          INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_FileTypes] PRIMARY KEY,
    [Name]        NVARCHAR(50)   NOT NULL,
    [Extension]   NVARCHAR(10)   NULL,
    [Icon]        NVARCHAR(50)   NOT NULL,
    [MimeType]    NVARCHAR(100)  NULL,
    [Description] NVARCHAR(1000) NULL,
    [IsActive]    BIT            NOT NULL,
    [CreatedAt]   DATETIME2      NOT NULL,
    [UpdatedAt]   DATETIME2      NOT NULL,
    [CreatedById] INT            NULL,
    CONSTRAINT [FK_FileTypes_Users_CreatedById] FOREIGN KEY ([CreatedById]) REFERENCES [arc].[Users]([Id])
);
CREATE UNIQUE INDEX [IX_FileTypes_Name] ON [arc].[FileTypes]([Name]);
CREATE INDEX [IX_FileTypes_CreatedById] ON [arc].[FileTypes]([CreatedById]);

/* ------------------------------------------------------------- records */
CREATE TABLE [arc].[Folders] (
    [Id]             INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_Folders] PRIMARY KEY,
    [Name]           NVARCHAR(200)  NOT NULL,
    [Description]    NVARCHAR(1000) NULL,
    [Icon]           NVARCHAR(50)   NOT NULL,
    [Color]          NVARCHAR(20)   NOT NULL,
    [DepartmentId]   INT            NOT NULL,
    [CategoryId]     INT            NULL,
    [ParentFolderId] INT            NULL,
    [IsActive]       BIT            NOT NULL,
    [IsArchived]     BIT            NOT NULL,
    [CreatedAt]      DATETIME2      NOT NULL,
    [UpdatedAt]      DATETIME2      NOT NULL,
    [CreatedById]    INT            NULL,
    CONSTRAINT [FK_Folders_Departments_DepartmentId] FOREIGN KEY ([DepartmentId]) REFERENCES [arc].[Departments]([Id]),
    CONSTRAINT [FK_Folders_DocumentCategories_CategoryId] FOREIGN KEY ([CategoryId]) REFERENCES [arc].[DocumentCategories]([Id]),
    CONSTRAINT [FK_Folders_Folders_ParentFolderId] FOREIGN KEY ([ParentFolderId]) REFERENCES [arc].[Folders]([Id]),
    CONSTRAINT [FK_Folders_Users_CreatedById] FOREIGN KEY ([CreatedById]) REFERENCES [arc].[Users]([Id])
);
-- Unfiltered on purpose: NULL parents count as equal, so root folder names are unique per department.
CREATE UNIQUE INDEX [IX_Folders_DepartmentId_ParentFolderId_Name] ON [arc].[Folders]([DepartmentId], [ParentFolderId], [Name]);
CREATE INDEX [IX_Folders_CategoryId] ON [arc].[Folders]([CategoryId]);
CREATE INDEX [IX_Folders_ParentFolderId] ON [arc].[Folders]([ParentFolderId]);
CREATE INDEX [IX_Folders_CreatedById] ON [arc].[Folders]([CreatedById]);

CREATE TABLE [arc].[Documents] (
    [Id]               INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_Documents] PRIMARY KEY,
    [Name]             NVARCHAR(255)  NOT NULL,
    [FileType]         NVARCHAR(20)   NULL,
    [SizeBytes]        BIGINT         NOT NULL,
    [CategoryId]       INT            NULL,
    [DepartmentId]     INT            NULL,
    [FolderId]         INT            NULL,
    [Description]      NVARCHAR(4000) NULL,
    [StoredPath]       NVARCHAR(400)  NULL,
    [OriginalFileName] NVARCHAR(255)  NULL,
    [Sha256]           NVARCHAR(64)   NULL,
    [Status]           NVARCHAR(20)   NOT NULL,
    [Version]          INT            NOT NULL,
    [IsConfidential]   BIT            NOT NULL,
    [UploadedById]     INT            NULL,
    [ApprovedById]     INT            NULL,
    [ApprovedAt]       DATETIME2      NULL,
    [UploadedAt]       DATETIME2      NOT NULL,
    [UpdatedAt]        DATETIME2      NOT NULL,
    [LastAccessed]     DATETIME2      NULL,
    [ViewCount]        INT            NOT NULL,
    [DownloadCount]    INT            NOT NULL,
    CONSTRAINT [FK_Documents_DocumentCategories_CategoryId] FOREIGN KEY ([CategoryId]) REFERENCES [arc].[DocumentCategories]([Id]),
    CONSTRAINT [FK_Documents_Departments_DepartmentId] FOREIGN KEY ([DepartmentId]) REFERENCES [arc].[Departments]([Id]),
    CONSTRAINT [FK_Documents_Folders_FolderId] FOREIGN KEY ([FolderId]) REFERENCES [arc].[Folders]([Id]),
    CONSTRAINT [FK_Documents_Users_UploadedById] FOREIGN KEY ([UploadedById]) REFERENCES [arc].[Users]([Id]),
    CONSTRAINT [FK_Documents_Users_ApprovedById] FOREIGN KEY ([ApprovedById]) REFERENCES [arc].[Users]([Id])
);
CREATE INDEX [IX_Documents_DepartmentId_CategoryId] ON [arc].[Documents]([DepartmentId], [CategoryId]);
CREATE INDEX [IX_Documents_UploadedAt] ON [arc].[Documents]([UploadedAt]);
CREATE INDEX [IX_Documents_Status] ON [arc].[Documents]([Status]);
CREATE INDEX [IX_Documents_FolderId] ON [arc].[Documents]([FolderId]);
CREATE INDEX [IX_Documents_CategoryId] ON [arc].[Documents]([CategoryId]);
CREATE INDEX [IX_Documents_UploadedById] ON [arc].[Documents]([UploadedById]);
CREATE INDEX [IX_Documents_ApprovedById] ON [arc].[Documents]([ApprovedById]);

CREATE TABLE [arc].[Notifications] (
    [Id]        INT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_Notifications] PRIMARY KEY,
    [UserId]    INT            NOT NULL,
    [Message]   NVARCHAR(1000) NOT NULL,
    [Type]      NVARCHAR(20)   NOT NULL,
    [IsRead]    BIT            NOT NULL,
    [Link]      NVARCHAR(300)  NULL,
    [CreatedAt] DATETIME2      NOT NULL,
    [ReadAt]    DATETIME2      NULL,
    CONSTRAINT [FK_Notifications_Users_UserId] FOREIGN KEY ([UserId]) REFERENCES [arc].[Users]([Id]) ON DELETE CASCADE
);
CREATE INDEX [IX_Notifications_UserId_IsRead] ON [arc].[Notifications]([UserId], [IsRead]);

/* ------------------------------------------------------------- audit */
CREATE TABLE [arc].[AuditLogs] (
    [Id]            BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_AuditLogs] PRIMARY KEY,
    [UserId]        INT            NULL,
    [UserName]      NVARCHAR(150)  NOT NULL,
    [Action]        NVARCHAR(30)   NOT NULL,
    [Module]        NVARCHAR(50)   NOT NULL,
    [EntityName]    NVARCHAR(100)  NULL,
    [EntityId]      INT            NULL,
    [EntityLabel]   NVARCHAR(255)  NULL,
    [Description]   NVARCHAR(2000) NULL,
    [ChangesJson]   NVARCHAR(MAX)  NULL,
    [Status]        NVARCHAR(10)   NOT NULL,
    [IpAddress]     NVARCHAR(45)   NULL,
    [UserAgent]     NVARCHAR(500)  NULL,
    [RequestMethod] NVARCHAR(10)   NULL,
    [RequestPath]   NVARCHAR(500)  NULL,
    [CreatedAt]     DATETIME2      NOT NULL,
    CONSTRAINT [FK_AuditLogs_Users_UserId] FOREIGN KEY ([UserId]) REFERENCES [arc].[Users]([Id])
);
CREATE INDEX [IX_AuditLogs_CreatedAt] ON [arc].[AuditLogs]([CreatedAt]);
CREATE INDEX [IX_AuditLogs_UserId_Action] ON [arc].[AuditLogs]([UserId], [Action]);
CREATE INDEX [IX_AuditLogs_Module] ON [arc].[AuditLogs]([Module]);
CREATE INDEX [IX_AuditLogs_EntityName_EntityId] ON [arc].[AuditLogs]([EntityName], [EntityId]);

CREATE TABLE [arc].[LoginLogs] (
    [Id]        BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_LoginLogs] PRIMARY KEY,
    [UserId]    INT              NULL,
    [UserName]  NVARCHAR(150)    NOT NULL,
    [Event]     NVARCHAR(20)     NOT NULL,
    [Reason]    NVARCHAR(255)    NULL,
    [IpAddress] NVARCHAR(45)     NULL,
    [UserAgent] NVARCHAR(500)    NULL,
    [Browser]   NVARCHAR(60)     NULL,
    [Os]        NVARCHAR(60)     NULL,
    [Device]    NVARCHAR(20)     NULL,
    [SessionId] UNIQUEIDENTIFIER NULL,
    [CreatedAt] DATETIME2        NOT NULL,
    CONSTRAINT [FK_LoginLogs_Users_UserId] FOREIGN KEY ([UserId]) REFERENCES [arc].[Users]([Id])
);
CREATE INDEX [IX_LoginLogs_CreatedAt] ON [arc].[LoginLogs]([CreatedAt]);
CREATE INDEX [IX_LoginLogs_UserName_Event_CreatedAt] ON [arc].[LoginLogs]([UserName], [Event], [CreatedAt]);
CREATE INDEX [IX_LoginLogs_IpAddress_CreatedAt] ON [arc].[LoginLogs]([IpAddress], [CreatedAt]);
CREATE INDEX [IX_LoginLogs_UserId] ON [arc].[LoginLogs]([UserId]);

COMMIT TRANSACTION;
GO

/* -----------------------------------------------------------------------------
   Optional hardening: the application login only needs DML on [arc].
   Audit tables are append-only for the application.
   -----------------------------------------------------------------------------
   CREATE USER [archive_app] FOR LOGIN [archive_app];
   GRANT SELECT, INSERT, UPDATE, DELETE ON SCHEMA::[arc] TO [archive_app];
   DENY  UPDATE, DELETE ON [arc].[AuditLogs] TO [archive_app];
   -- LoginLogs: user deletion clears UserId, so UPDATE stays allowed there.
   -- With DENY on AuditLogs, deleting a user who has activity entries fails by design (records are kept);
   -- deactivate such accounts instead, or drop the DENY.
   ----------------------------------------------------------------------------- */
