using System.Reflection;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;

namespace BankArchive.Api.Security;

/// <summary>
/// Start-up check (default deny): every controller action must carry exactly one access rule and may only name
/// permission codes that exist in <see cref="PermissionRegistry"/>. The API refuses to start otherwise.
/// </summary>
public static class EndpointRbacVerifier
{
    public static void Verify(Assembly assembly)
    {
        var problems = new List<string>();
        var controllers = assembly.GetTypes().Where(t => typeof(ControllerBase).IsAssignableFrom(t) && !t.IsAbstract);
        foreach (var type in controllers)
        {
            var classRules = type.GetCustomAttributes(true).Where(IsRule).ToList();
            foreach (var method in type.GetMethods(BindingFlags.Instance | BindingFlags.Public | BindingFlags.DeclaredOnly))
            {
                if (!method.GetCustomAttributes(true).OfType<HttpMethodAttribute>().Any()) continue;
                var rules = method.GetCustomAttributes(true).Where(IsRule).ToList();
                if (rules.Count == 0) rules = classRules;
                var name = $"{type.Name}.{method.Name}";
                if (rules.Count == 0) problems.Add($"{name} has no access rule");
                else if (rules.Count > 1) problems.Add($"{name} has more than one access rule");
                foreach (var code in rules.OfType<IRbacRule>().SelectMany(r => r.Codes))
                    if (!PermissionRegistry.IsKnown(code)) problems.Add($"{name} names unknown permission {code}");
            }
        }
        if (problems.Count > 0)
            throw new InvalidOperationException("RBAC configuration error:\n  " + string.Join("\n  ", problems));
    }

    private static bool IsRule(object attribute) => attribute is IRbacRule or IAllowAnonymous;
}
