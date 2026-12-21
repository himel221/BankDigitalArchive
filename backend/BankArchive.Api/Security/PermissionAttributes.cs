using BankArchive.Api.Domain;
using BankArchive.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace BankArchive.Api.Security;

/// <summary>
/// Every endpoint carries exactly one access rule; <see cref="EndpointRbacVerifier"/> stops the API from starting
/// when one is missing (default deny):
///   [RequirePermission("ARC.DOCUMENTS.CREATE")]  needs that permission (all listed, or any with Any = true)
///   [CheckedInAction("...")]                    signed in; the action itself checks the listed permissions
///   [SelfService]                               signed in; only touches the user's own account
///   [AllowAnonymous]                            no sign-in (login, register, public configuration)
/// </summary>
public interface IRbacRule
{
    string[] Codes { get; }
}

[AttributeUsage(AttributeTargets.Method | AttributeTargets.Class, AllowMultiple = false)]
public sealed class RequirePermissionAttribute(params string[] codes) : Attribute, IAsyncAuthorizationFilter, IRbacRule
{
    public string[] Codes { get; } = codes;
    /// <summary>When true, any one of the codes is enough.</summary>
    public bool Any { get; set; }

    public async Task OnAuthorizationAsync(AuthorizationFilterContext context)
    {
        var current = context.HttpContext.RequestServices.GetRequiredService<ICurrentUser>();
        if (!current.IsAuthenticated)
        {
            context.Result = new UnauthorizedObjectResult(new { status = "error", code = "AUTH_REQUIRED", message = "Authentication required." });
            return;
        }
        var ok = Any ? current.HasAny(Codes) : current.HasAll(Codes);
        if (!ok)
            context.Result = await Denial.BuildAsync(context.HttpContext, string.Join(", ", Codes), null);
    }
}

[AttributeUsage(AttributeTargets.Method, AllowMultiple = false)]
public sealed class CheckedInActionAttribute(params string[] codes) : Attribute, IRbacRule
{
    public string[] Codes { get; } = codes;
}

[AttributeUsage(AttributeTargets.Method | AttributeTargets.Class, AllowMultiple = false)]
public sealed class SelfServiceAttribute : Attribute, IRbacRule
{
    public string[] Codes => Array.Empty<string>();
}

/// <summary>Endpoints reachable while the account must still change its password.</summary>
[AttributeUsage(AttributeTargets.Method | AttributeTargets.Class, AllowMultiple = false)]
public sealed class AllowDuringPasswordChangeAttribute : Attribute { }

/// <summary>Global filter: an account flagged MustChangePassword can only reach the password endpoints.</summary>
public sealed class MustChangePasswordFilter(ICurrentUser current) : IAuthorizationFilter
{
    public void OnAuthorization(AuthorizationFilterContext context)
    {
        if (!current.IsAuthenticated || !current.User.MustChangePassword) return;
        var meta = context.ActionDescriptor.EndpointMetadata;
        if (meta.OfType<AllowDuringPasswordChangeAttribute>().Any() || meta.OfType<IAllowAnonymous>().Any()) return;
        context.Result = new ObjectResult(new
        {
            status = "error", code = "PASSWORD_CHANGE_REQUIRED",
            message = "For your security, please set a new password before continuing.",
        }) { StatusCode = StatusCodes.Status403Forbidden };
    }
}

/// <summary>Builds the 403 answer and records the denial in the activity log.</summary>
public static class Denial
{
    public static async Task<IActionResult> BuildAsync(HttpContext http, string? code, string? message)
    {
        message ??= "You do not have permission to perform this action.";
        var audit = http.RequestServices.GetRequiredService<AuditService>();
        await audit.LogAsync(AuditAction.AccessDenied, "Security",
            $"Access denied to {http.Request.Method} {http.Request.Path}" + (code != null ? $" (requires {code})" : ""),
            status: "FAILED");
        var label = code != null && PermissionRegistry.PermissionLabels.TryGetValue(code, out var l) ? l : code;
        return new ObjectResult(new { status = "error", code = "ACCESS_DENIED", message, requiredPermission = label })
        {
            StatusCode = StatusCodes.Status403Forbidden,
        };
    }
}
