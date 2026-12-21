using BankArchive.Api.Security;
using Microsoft.AspNetCore.Mvc;

namespace BankArchive.Api.Controllers;

[ApiController]
[Produces("application/json")]
public abstract class ApiControllerBase : ControllerBase
{
    protected ICurrentUser Me => HttpContext.RequestServices.GetRequiredService<ICurrentUser>();

    protected ObjectResult Error(string message, int status = StatusCodes.Status400BadRequest) =>
        StatusCode(status, new { status = "error", message });

    protected ObjectResult Errors(IEnumerable<string> messages, int status = StatusCodes.Status400BadRequest)
    {
        var list = messages.ToList();
        return StatusCode(status, new { status = "error", message = string.Join(" ", list), errors = list });
    }

    protected OkObjectResult Done(string message, object? data = null) => Ok(new { status = "success", message, data });

    /// <summary>403 answer plus an ACCESS_DENIED entry in the activity log.</summary>
    protected Task<IActionResult> Deny(string? code = null, string? message = null) => Denial.BuildAsync(HttpContext, code, message);

    protected Task<IActionResult> OutOfScope(string what = "record") =>
        Deny("ARC.DOCUMENTS.VIEW", $"This {what} is outside your access scope.");
}
