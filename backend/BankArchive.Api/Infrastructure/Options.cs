namespace BankArchive.Api.Infrastructure;

public sealed class ArchiveOptions
{
    public string BrandName { get; set; } = "Bank Digital Archive";
    public string OrgName { get; set; } = "Enterprise Records Management";
    public string Version { get; set; } = "6.0";
    public string TimeZone { get; set; } = "Asia/Dhaka";
    public int MaxUploadMb { get; set; } = 50;
    public bool AllowSelfRegistration { get; set; } = true;
    public bool RegistrationRequiresApproval { get; set; } = true;
    /// <summary>
    /// Maker-checker: every upload starts as Pending and nobody may approve a document they uploaded themselves.
    /// When false, uploads by holders of ARC.DOCUMENTS.APPROVE are approved immediately.
    /// </summary>
    public bool MakerChecker { get; set; } = true;
    /// <summary>Use X-Forwarded-For for client IPs (only behind a trusted reverse proxy).</summary>
    public bool TrustForwardedFor { get; set; }
}

public sealed class SecurityOptions
{
    public int LockoutThreshold { get; set; } = 5;
    public int LockoutMinutes { get; set; } = 15;
    public int IdleTimeoutMinutes { get; set; } = 30;
    /// <summary>Absolute session lifetime.</summary>
    public int SessionHours { get; set; } = 8;
    public int PasswordMinLength { get; set; } = 10;
}

public sealed class JwtOptions
{
    public string Issuer { get; set; } = "BankArchive";
    public string Audience { get; set; } = "BankArchive.Web";
    /// <summary>HMAC key, at least 32 characters. Keep it out of source control (user-secrets / environment).</summary>
    public string Key { get; set; } = "";
}

public sealed class StorageOptions
{
    /// <summary>Folder of archived files. Never exposed through static file hosting.</summary>
    public string DocumentsPath { get; set; } = "storage/documents";
    /// <summary>Folder of profile pictures, served at /media/avatars.</summary>
    public string AvatarsPath { get; set; } = "storage/avatars";
}

public sealed class SeedOptions
{
    public bool DefaultRoles { get; set; } = true;
    public bool MasterData { get; set; } = true;
    public string AdminUserName { get; set; } = "admin";
    public string AdminEmail { get; set; } = "admin@example.com";
    /// <summary>Initial password of the first administrator; must be changed at first sign-in.</summary>
    public string AdminPassword { get; set; } = "";
}
