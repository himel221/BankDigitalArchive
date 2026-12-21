using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace BankArchive.Api.Security;

/// <summary>Issues the bearer token. It only identifies the session; rights are read from the database on each request.</summary>
public sealed class TokenService(IOptions<JwtOptions> options)
{
    public const string SessionClaim = "sid";

    public static SymmetricSecurityKey SigningKey(JwtOptions o)
    {
        if (string.IsNullOrWhiteSpace(o.Key) || o.Key.Length < 32)
            throw new InvalidOperationException("Jwt:Key must be set to a secret of at least 32 characters.");
        return new SymmetricSecurityKey(Encoding.UTF8.GetBytes(o.Key));
    }

    public string Issue(User user, UserSession session)
    {
        var o = options.Value;
        var claims = new[]
        {
            new Claim(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
            new Claim(JwtRegisteredClaimNames.UniqueName, user.UserName),
            new Claim(SessionClaim, session.Id.ToString()),
            new Claim(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString("N")),
        };
        var token = new JwtSecurityToken(o.Issuer, o.Audience, claims, notBefore: DateTime.UtcNow,
            expires: session.ExpiresAt, signingCredentials: new SigningCredentials(SigningKey(o), SecurityAlgorithms.HmacSha256));
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}
