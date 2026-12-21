# Bank Digital Archive v6 — React + ASP.NET Core 8 + SQL Server

The Django "Bank Digital Archive" rebuilt as a **React (Vite + JavaScript) SPA** on top of an **ASP.NET Core 8 Web API**
with **Microsoft SQL Server** (EF Core). Same structure (departments → categories → folders → documents), same corporate
design system, and a stricter, enterprise-grade role-based access model.

```
BankDigitalArchive/
├── backend/                     ASP.NET Core 8 Web API (BankArchive.sln)
│   └── BankArchive.Api/
│       ├── Controllers/         Auth, Dashboard, Documents, Folders, MasterData, Users, Roles, Logs, Reports, Account, Notifications
│       ├── Security/            PermissionRegistry, RBAC service, [RequirePermission], session validation, password policy, JWT
│       ├── Services/            AccessScope (data scope), AuditService (activity + login log, lockout), FileStorage, Notifier
│       ├── Data/                ArchiveDbContext (schema [arc]), DbSeeder
│       └── Domain/              Entities and constants
├── frontend/                    React 18 + JavaScript (JSX) + React Router (Vite)
│   └── src/{api,auth,components,pages,styles}
└── database/
    ├── 01_schema.sql            Full SQL Server schema (same model as EF Core)
    └── 02_migrate_from_django.sql  One-time copy of the old Django data (users keep their passwords)
```

## 1. Run it locally

**Requirements:** .NET 8 SDK, Node.js 18+, SQL Server 2017+ (Express/Developer is fine).

### Database
Create an empty database, then either let the API create the tables on first start
(`Database:EnsureCreated = true`, the default) or run `database/01_schema.sql` yourself.

```sql
CREATE DATABASE BankArchiveDB;
```

### API
```bash
cd backend/BankArchive.Api
# connection string (Windows authentication shown; use User Id=...;Password=... for SQL logins)
dotnet user-secrets init
dotnet user-secrets set "ConnectionStrings:Archive" "Server=localhost;Database=BankArchiveDB;Trusted_Connection=True;TrustServerCertificate=True"
dotnet user-secrets set "Seed:AdminPassword" "Change-Me-Now#2026"     # optional; otherwise one is generated and printed once
dotnet run                                                            # http://localhost:5080  (Swagger at /swagger)
```
On first start the API creates the schema, the permission catalogue, six default roles, master data and the first
administrator (`admin`, must change the password at first sign-in).

### Web app
```bash
cd frontend
npm install
npm run dev                                                           # http://localhost:5173 (proxies /api to :5080)
```

### Production
```bash
cd frontend && npm run build                                         # -> frontend/dist
# copy frontend/dist/* to backend/BankArchive.Api/wwwroot/ : the API then serves the app and the API from one site
cd backend/BankArchive.Api && dotnet publish -c Release -o ./publish
```
Required settings (environment variables use `__`, e.g. `Jwt__Key`):

| Setting | Purpose |
|---|---|
| `ConnectionStrings__Archive` | SQL Server connection string |
| `Jwt__Key` | **Required.** Random secret, 32+ characters. Never commit it |
| `Storage__DocumentsPath` | Folder for archived files (outside the web root; never served statically) |
| `Storage__AvatarsPath` | Folder for profile pictures (served at `/media/avatars`) |
| `Archive__MaxUploadMb`, `Archive__TimeZone` | Upload limit (also adjust `web.config` on IIS), organisation time zone |
| `Archive__MakerChecker` | `true` (default): uploads stay Pending until a different person approves them |
| `Archive__AllowSelfRegistration` | `false` hides "Request an account" |
| `Archive__TrustForwardedFor` | `true` only behind a trusted reverse proxy |
| `Security__IdleTimeoutMinutes`, `Security__SessionHours`, `Security__LockoutThreshold`, `Security__LockoutMinutes`, `Security__PasswordMinLength` | Session and password policy |
| `Database__EnsureCreated` | Set `false` once DBAs manage the schema with `01_schema.sql` |

`web.config` is included for IIS (in-process hosting, 60 MB request limit). Serve over HTTPS only.

## 2. Moving the existing Django data
1. Create a **new** database and run `database/01_schema.sql` (do not start the API against it yet).
2. Open `database/02_migrate_from_django.sql` in SSMS, switch on **Query → SQLCMD Mode**, set `SourceDb` to the old
   Django database name and execute. It copies users, profiles, roles, permissions, role assignments, master data,
   folders, documents, notifications and both logs, keeping all IDs.
3. Copy `media/documents/*` to `Storage:DocumentsPath` and `media/profile_pics/*` to `Storage:AvatarsPath`.
4. Start the API. Users sign in with their **existing passwords** (Django PBKDF2 hashes are verified and upgraded on first sign-in).

> The `.env` file of the old project (SQL Server credentials) was not copied into this project. Keep such secrets in
> user-secrets / environment variables, and rotate the old password if that file was ever shared.

## 3. Role-based access control

**Permission codes** follow `MODULE.SCREEN.ACTION` (e.g. `ARC.DOCUMENTS.APPROVE`) and live in one place:
`Security/PermissionRegistry.cs`. The `Permissions` table is synchronised from it at every start.

| Module | Screens | Actions |
|---|---|---|
| `ARC` Workspace | Dashboard, Documents, Folders | View, Create, Edit, Delete, Approve, Download, Print + `VIEW_ALL` (all departments), `VIEW_CONFIDENTIAL` |
| `MDM` Master Data | Departments, Categories, File types | View, Create, Edit, Delete, Download, Print |
| `SEC` Administration | Users, Roles | + Approve (account requests) |
| `AUD` Audit & Compliance | Activity log, Login log | View, Download, Print |

**Enforcement (server side — the UI only hides what the server already refuses)**
* Default deny: every endpoint needs a signed-in user, and every controller action must carry exactly one rule
  (`[RequirePermission]`, `[CheckedInAction]`, `[SelfService]` or `[AllowAnonymous]`). `EndpointRbacVerifier` stops the
  API from starting if one is missing or names an unknown permission.
* Rights are read from the database on every request: role changes, disabled roles and expired assignments apply at once.
* A right only counts while its screen's **View** right is held.
* **Data scope**: without "All departments" a user sees only their department's records (no department = nothing);
  confidential documents need "Confidential" (uploaders always see their own).
* Every denial is written to the activity log as `ACCESS_DENIED` with the required permission.

**Corporate controls**
* **Multiple roles per user**, effective rights = union of active roles.
* **Time-bound access**: each role assignment can have an end date (temporary/audit access expires by itself).
* **Maker-checker**: uploads stay *Pending*; a different person with *Approve* must approve them. Self-approval is refused.
* **Segregation of duties**: conflicting rights (e.g. maker + checker, role editing + user editing) are flagged in the
  role editor, on user pages and in the risk review.
* **No privilege escalation**: nobody can grant a right they do not hold, assign a role containing one, or edit, reset,
  deactivate or delete an account more powerful than themselves; nobody changes their own roles; the System
  Administrator role always holds everything and cannot be disabled.
* **Sessions are server-side**: idle timeout, absolute expiry, "sign out everywhere", per-session revoke, sessions ended
  on deactivation and password reset; lockout after repeated failures; forced password change for new/reset accounts.
* **Audit**: field-level diffs for edits, permission added/removed lists for role changes, CSV export and print with
  their own rights, SHA-256 of every uploaded file.

**Default roles** (editable under *Roles & Permissions*): System Administrator, Archive Administrator, Department
Manager, Compliance Auditor, Records Officer, Read-only User.

**Adding a screen**: add it to `PermissionRegistry.Screens`, protect its endpoints with `[RequirePermission("...")]`,
add the route and menu entry in the React app, restart the API.
