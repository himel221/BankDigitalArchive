using BankArchive.Api.Domain;

namespace BankArchive.Api.Security;

/// <summary>
/// The signed-in user of this request. Filled once per request by <see cref="SessionValidator"/> from the database,
/// so permission changes apply immediately, without signing in again.
/// </summary>
public interface ICurrentUser
{
    bool IsAuthenticated { get; }
    int Id { get; }
    User User { get; }
    Guid? SessionId { get; }
    IReadOnlySet<string> Permissions { get; }
    bool IsSuperUser { get; }
    int? DepartmentId { get; }
    bool Has(string code);
    bool HasAll(params string[] codes);
    bool HasAny(params string[] codes);
}

public sealed class CurrentUser : ICurrentUser
{
    private User? _user;
    private IReadOnlySet<string> _permissions = new HashSet<string>();

    public bool IsAuthenticated => _user != null;
    public int Id => User.Id;
    public User User => _user ?? throw new InvalidOperationException("No signed-in user for this request.");
    public Guid? SessionId { get; private set; }
    public IReadOnlySet<string> Permissions => _permissions;
    public bool IsSuperUser => _user?.IsSuperUser == true;
    public int? DepartmentId => _user?.DepartmentId;

    public void Initialize(User user, Guid? sessionId, IReadOnlySet<string> permissions)
    {
        _user = user;
        SessionId = sessionId;
        _permissions = permissions;
    }

    public void Refresh(IReadOnlySet<string> permissions) => _permissions = permissions;

    public bool Has(string code) => _permissions.Contains(code);
    public bool HasAll(params string[] codes) => codes.All(_permissions.Contains);
    public bool HasAny(params string[] codes) => codes.Any(_permissions.Contains);
}
