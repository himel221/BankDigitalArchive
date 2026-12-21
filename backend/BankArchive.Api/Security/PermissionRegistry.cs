namespace BankArchive.Api.Security;

public sealed record ActionDef(string Key, string Label, string Icon);
public sealed record RightDef(string Code, string Description);
public sealed record ExtraDef(string Code, string Label, string Description);

/// <summary>Two rights that should not sit in one role (segregation of duties).</summary>
public sealed record SodRule(string Id, string First, string Second, string Risk);

public sealed class ScreenDef
{
    public required string Key { get; init; }
    public required string Module { get; init; }
    public required string Screen { get; init; }
    public required string Section { get; init; }
    public required string Label { get; init; }
    public required string Icon { get; init; }
    public required string Route { get; init; }
    public required string Description { get; init; }
    /// <summary>action key (view, create, ...) -> right.</summary>
    public required IReadOnlyDictionary<string, RightDef> Actions { get; init; }
    public required IReadOnlyList<ExtraDef> Extras { get; init; }
    public string ViewCode => Actions["view"].Code;
}

/// <summary>
/// The single list of everything that can be allowed or denied.
/// A permission code has the form MODULE.SCREEN.ACTION, e.g. ARC.DOCUMENTS.CREATE.
/// To add a screen: add it to <see cref="Screens"/>, protect its endpoints with [RequirePermission],
/// and restart the API: the Permission table, role editor, menus and reports pick it up.
/// </summary>
public static class PermissionRegistry
{
    public const string Archive = "ARC", MasterData = "MDM", Security = "SEC", Audit = "AUD";
    public const string RoleSuperAdmin = "SUPER_ADMIN";
    public const string DefaultSignupRole = "VIEWER";

    public static readonly IReadOnlyDictionary<string, string> ModuleNames = new Dictionary<string, string>
    {
        [Archive] = "Workspace", [MasterData] = "Master Data", [Security] = "Administration", [Audit] = "Audit & Compliance",
    };

    public static readonly IReadOnlyList<ActionDef> Actions = new[]
    {
        new ActionDef("view", "View", "fa-eye"),
        new ActionDef("create", "Create", "fa-plus"),
        new ActionDef("edit", "Edit", "fa-pen"),
        new ActionDef("delete", "Delete", "fa-trash-can"),
        new ActionDef("approve", "Approve", "fa-circle-check"),
        new ActionDef("export", "Download", "fa-download"),
        new ActionDef("print", "Print", "fa-print"),
    };

    public static readonly IReadOnlyList<ScreenDef> Screens;
    public static readonly IReadOnlyDictionary<string, ScreenDef> ScreensByKey;
    public static readonly IReadOnlyList<string> Sections;
    public static readonly IReadOnlyList<string> AllPermissions;
    public static readonly IReadOnlyDictionary<string, string> PermissionLabels;
    /// <summary>code -> the VIEW code of its screen (every non-view right depends on it).</summary>
    public static readonly IReadOnlyDictionary<string, string> ViewDependency;

    /// <summary>Rights flagged as sensitive in the role editor and in access reviews.</summary>
    public static readonly IReadOnlySet<string> Privileged = new HashSet<string>
    {
        "SEC.ROLES.CREATE", "SEC.ROLES.EDIT", "SEC.ROLES.DELETE", "SEC.USERS.CREATE", "SEC.USERS.EDIT", "SEC.USERS.DELETE",
        "SEC.USERS.APPROVE", "ARC.DOCUMENTS.DELETE", "ARC.DOCUMENTS.VIEW_ALL", "ARC.DOCUMENTS.VIEW_CONFIDENTIAL",
        "MDM.DEPARTMENTS.DELETE", "MDM.CATEGORIES.DELETE", "MDM.FILE_TYPES.DELETE",
        "AUD.ACTIVITY_LOG.DELETE", "AUD.LOGIN_LOG.DELETE",
    };

    /// <summary>Pre-ticked when a new role is created.</summary>
    public static readonly IReadOnlyList<string> NewRolePermissions = new[] { "ARC.DASHBOARD.VIEW" };

    public static readonly IReadOnlyList<SodRule> SodRules = new[]
    {
        new SodRule("SOD-01", "ARC.DOCUMENTS.CREATE", "ARC.DOCUMENTS.APPROVE",
            "Maker and checker in one role. The system still refuses approval of one's own uploads."),
        new SodRule("SOD-02", "SEC.ROLES.EDIT", "SEC.USERS.EDIT",
            "The same person can both define access and give it to accounts."),
        new SodRule("SOD-03", "SEC.USERS.CREATE", "SEC.USERS.APPROVE",
            "The same person can create accounts and approve account requests."),
        new SodRule("SOD-04", "AUD.ACTIVITY_LOG.VIEW", "ARC.DOCUMENTS.DELETE",
            "An auditor who can also delete the records being audited."),
    };

    static PermissionRegistry()
    {
        static Dictionary<string, string> ListActions(string what, params (string Key, string Text)[] overrides)
        {
            var d = new Dictionary<string, string>
            {
                ["view"] = $"View {what}", ["create"] = $"Add {what}", ["edit"] = $"Edit {what}",
                ["delete"] = $"Delete unused {what}", ["export"] = $"Download the list of {what} (CSV)",
                ["print"] = $"Print the list of {what}",
            };
            foreach (var (k, t) in overrides) d[k] = t;
            return d;
        }

        static ScreenDef Screen(string key, string module, string screen, string label, string icon, string route,
            string description, Dictionary<string, string> actions, params (string Action, string Label, string Text)[] extras)
        {
            var prefix = $"{module}.{screen}.";
            return new ScreenDef
            {
                Key = key, Module = module, Screen = screen, Section = ModuleNames[module], Label = label, Icon = icon,
                Route = route, Description = description,
                Actions = actions.ToDictionary(a => a.Key, a => new RightDef(prefix + a.Key.ToUpperInvariant(), a.Value)),
                Extras = extras.Select(x => new ExtraDef(prefix + x.Action, x.Label, x.Text)).ToList(),
            };
        }

        var screens = new List<ScreenDef>
        {
            Screen("dashboard", Archive, "DASHBOARD", "Dashboard", "fa-gauge-high", "/dashboard",
                "Home page with KPIs, storage and recent activity.", new() { ["view"] = "Open the dashboard" }),
            Screen("document", Archive, "DOCUMENTS", "Documents", "fa-file-lines", "/documents",
                "Archived records. Limited to the user's own department unless \"All departments\" is given.",
                new()
                {
                    ["view"] = "View, search and preview documents", ["create"] = "Upload new documents",
                    ["edit"] = "Edit document details", ["delete"] = "Delete documents",
                    ["approve"] = "Change the status of documents (approve, reject, archive)",
                    ["export"] = "Download files and the document list", ["print"] = "Print documents and the document list",
                },
                ("VIEW_ALL", "All departments", "See documents of every department, not only their own"),
                ("VIEW_CONFIDENTIAL", "Confidential", "Open documents marked confidential")),
            Screen("folder", Archive, "FOLDERS", "Folders", "fa-folder-tree", "/folders",
                "Folder structure inside each department.", ListActions("folders", ("delete", "Delete empty folders"))),
            Screen("department", MasterData, "DEPARTMENTS", "Departments", "fa-building", "/master-data/department",
                "Organisational units that own documents.", ListActions("departments")),
            Screen("category", MasterData, "CATEGORIES", "Categories", "fa-tags", "/master-data/category",
                "Document classifications such as Loan, Credit or HR.", ListActions("categories")),
            Screen("filetype", MasterData, "FILE_TYPES", "File types", "fa-file-circle-check", "/master-data/file_type",
                "File formats accepted for upload.", ListActions("file types")),
            Screen("user", Security, "USERS", "Users", "fa-users", "/users", "User accounts and their lifecycle.",
                ListActions("users", ("create", "Create user accounts"),
                    ("edit", "Edit profiles, assign roles, reset passwords, end sessions"),
                    ("delete", "Delete or deactivate accounts"), ("approve", "Approve or reject self-registered accounts"))),
            Screen("role", Security, "ROLES", "Roles & Permissions", "fa-user-shield", "/roles",
                "Who can see and do what. Highly sensitive.",
                ListActions("roles", ("edit", "Change the permissions and name of roles, enable or disable roles"))),
            Screen("activity_log", Audit, "ACTIVITY_LOG", "Activity log", "fa-clock-rotate-left", "/logs/activity",
                "Audit trail of every change in the system.",
                new()
                {
                    ["view"] = "View the activity log", ["delete"] = "Delete activity log entries",
                    ["export"] = "Download the activity log (CSV)", ["print"] = "Print the activity log",
                }),
            Screen("login_log", Audit, "LOGIN_LOG", "Login log", "fa-right-to-bracket", "/logs/login",
                "Sign-in, sign-out and failed login attempts.",
                new()
                {
                    ["view"] = "View the login log", ["delete"] = "Delete login log entries",
                    ["export"] = "Download the login log (CSV)", ["print"] = "Print the login log",
                }),
        };

        Screens = screens;
        ScreensByKey = screens.ToDictionary(s => s.Key);
        Sections = screens.Select(s => s.Section).Distinct().ToList();

        var all = new List<string>();
        var labels = new Dictionary<string, string>();
        var dependency = new Dictionary<string, string>();
        foreach (var s in screens)
        {
            foreach (var (code, text) in Rights(s))
            {
                all.Add(code);
                labels[code] = $"{s.Label}: {text}";
                if (code != s.ViewCode) dependency[code] = s.ViewCode;
            }
        }
        AllPermissions = all;
        PermissionLabels = labels;
        ViewDependency = dependency;
    }

    /// <summary>(code, description) of every right of a screen, in display order.</summary>
    public static IEnumerable<(string Code, string Text)> Rights(ScreenDef s)
    {
        foreach (var a in Actions)
            if (s.Actions.TryGetValue(a.Key, out var r)) yield return (r.Code, r.Description);
        foreach (var x in s.Extras) yield return (x.Code, x.Description);
    }

    public static string ActionCode(string screenKey, string action) => ScreensByKey[screenKey].Actions[action].Code;

    public static bool IsKnown(string code) => PermissionLabels.ContainsKey(code);

    /// <summary>Keep known codes only and add the VIEW right every other right depends on.</summary>
    public static List<string> Normalize(IEnumerable<string> codes)
    {
        var set = codes.Where(IsKnown).ToHashSet();
        foreach (var c in set.ToList())
            if (ViewDependency.TryGetValue(c, out var view)) set.Add(view);
        return AllPermissions.Where(set.Contains).ToList();
    }

    /// <summary>A right only counts while the VIEW right of its screen is held.</summary>
    public static HashSet<string> Effective(IEnumerable<string> codes)
    {
        var set = codes.ToHashSet();
        return set.Where(c => IsKnown(c) && set.Contains(ViewDependency.GetValueOrDefault(c, c))).ToHashSet();
    }

    public static List<string> Labels(IEnumerable<string> codes) =>
        codes.OrderBy(c => c).Select(c => PermissionLabels.GetValueOrDefault(c, c)).ToList();

    public static IEnumerable<ScreenDef> VisibleScreens(IReadOnlySet<string> codes) => Screens.Where(s => codes.Contains(s.ViewCode));

    public static IEnumerable<SodRule> SodConflicts(IReadOnlySet<string> codes) =>
        SodRules.Where(r => codes.Contains(r.First) && codes.Contains(r.Second));

    /// <summary>The registry as sent to the browser (role editor, menus, access reviews).</summary>
    public static object Describe() => new
    {
        actions = Actions.Select(a => new { key = a.Key, label = a.Label, icon = a.Icon }),
        sections = Sections.Select(section => new
        {
            name = section,
            screens = Screens.Where(s => s.Section == section).Select(s => new
            {
                key = s.Key, module = s.Module, label = s.Label, icon = s.Icon, route = s.Route, description = s.Description,
                viewCode = s.ViewCode,
                actions = Actions.Where(a => s.Actions.ContainsKey(a.Key)).ToDictionary(
                    a => a.Key, a => new { code = s.Actions[a.Key].Code, description = s.Actions[a.Key].Description }),
                extras = s.Extras.Select(x => new { code = x.Code, label = x.Label, description = x.Description }),
            }),
        }),
        all = AllPermissions,
        labels = PermissionLabels,
        privileged = Privileged,
        dependencies = ViewDependency,
        sod = SodRules.Select(r => new { id = r.Id, first = r.First, second = r.Second, risk = r.Risk }),
    };
}
