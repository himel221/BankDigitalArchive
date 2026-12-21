namespace BankArchive.Api.Domain;

public static class DocumentStatus
{
    public const string Draft = "DRAFT", Pending = "PENDING", Approved = "APPROVED", Rejected = "REJECTED", Archived = "ARCHIVED";

    public static readonly IReadOnlyDictionary<string, string> Labels = new Dictionary<string, string>
    {
        [Draft] = "Draft", [Pending] = "Pending", [Approved] = "Approved", [Rejected] = "Rejected", [Archived] = "Archived",
    };

    public static string Label(string? code) => code != null && Labels.TryGetValue(code, out var l) ? l : code ?? "";
}

public static class NotificationType
{
    public const string Info = "INFO", Success = "SUCCESS", Warning = "WARNING", Error = "ERROR", Reminder = "REMINDER";
}

public static class AuditAction
{
    public const string Create = "CREATE", Update = "UPDATE", Delete = "DELETE", View = "VIEW", Download = "DOWNLOAD",
        Upload = "UPLOAD", Export = "EXPORT", Print = "PRINT", Approve = "APPROVE", Reject = "REJECT",
        Activate = "ACTIVATE", Deactivate = "DEACTIVATE", PasswordChange = "PASSWORD_CHANGE",
        PasswordReset = "PASSWORD_RESET", PermissionChange = "PERMISSION_CHANGE", AccessDenied = "ACCESS_DENIED",
        Search = "SEARCH", SessionRevoke = "SESSION_REVOKE";

    public static readonly IReadOnlyDictionary<string, string> Labels = new Dictionary<string, string>
    {
        [Create] = "Create", [Update] = "Update", [Delete] = "Delete", [View] = "View", [Download] = "Download",
        [Upload] = "Upload", [Export] = "Export", [Print] = "Print", [Approve] = "Approve", [Reject] = "Reject",
        [Activate] = "Activate", [Deactivate] = "Deactivate", [PasswordChange] = "Password Change",
        [PasswordReset] = "Password Reset", [PermissionChange] = "Permission Change", [AccessDenied] = "Access Denied",
        [Search] = "Search", [SessionRevoke] = "Session Revoked",
    };
}

public static class LoginEvent
{
    public const string Success = "LOGIN_SUCCESS", Failed = "LOGIN_FAILED", LockedOut = "LOCKED_OUT", Inactive = "INACTIVE",
        Logout = "LOGOUT", SessionTimeout = "SESSION_TIMEOUT", ForcedLogout = "FORCED_LOGOUT";

    public static readonly IReadOnlyDictionary<string, string> Labels = new Dictionary<string, string>
    {
        [Success] = "Login Success", [Failed] = "Login Failed", [LockedOut] = "Locked Out", [Inactive] = "Inactive Account",
        [Logout] = "Logout", [SessionTimeout] = "Session Timeout", [ForcedLogout] = "Forced Logout",
    };
}

public static class CategoryTypes
{
    public static readonly IReadOnlyDictionary<string, string> Labels = new Dictionary<string, string>
    {
        ["LOAN"] = "Loan", ["CREDIT"] = "Credit", ["HR"] = "Human Resources", ["FINANCE"] = "Finance", ["LEGAL"] = "Legal",
        ["OPERATIONS"] = "Operations", ["IT"] = "Information Technology", ["COMPLIANCE"] = "Compliance",
        ["RISK"] = "Risk Management", ["AUDIT"] = "Audit", ["OTHER"] = "Other",
    };
}

public static class FileRules
{
    public static readonly string[] AllowedExtensions =
    {
        "pdf", "jpg", "jpeg", "png", "gif", "webp", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "mp4", "mp3", "txt", "csv",
    };

    /// <summary>Formats a browser renders itself, and can therefore print.</summary>
    public static readonly HashSet<string> Printable = new() { "pdf", "jpg", "jpeg", "png", "gif", "webp", "txt", "csv" };

    public static readonly IReadOnlyDictionary<string, string> InlineTypes = new Dictionary<string, string>
    {
        ["pdf"] = "application/pdf", ["jpg"] = "image/jpeg", ["jpeg"] = "image/jpeg", ["png"] = "image/png",
        ["gif"] = "image/gif", ["webp"] = "image/webp", ["mp4"] = "video/mp4", ["mp3"] = "audio/mpeg",
        ["txt"] = "text/plain; charset=utf-8", ["csv"] = "text/plain; charset=utf-8",
    };

    /// <summary>File-type filter groups used by the document filters.</summary>
    public static readonly IReadOnlyDictionary<string, string[]> FilterGroups = new Dictionary<string, string[]>
    {
        ["JPG"] = new[] { "JPG", "JPEG", "PNG", "GIF", "WEBP" }, ["DOCX"] = new[] { "DOC", "DOCX" },
        ["XLSX"] = new[] { "XLS", "XLSX" }, ["PPTX"] = new[] { "PPT", "PPTX" },
    };
}
