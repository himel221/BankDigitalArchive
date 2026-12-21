using System.Security.Cryptography;
using System.Text;
using BankArchive.Api.Domain;
using BankArchive.Api.Infrastructure;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;

namespace BankArchive.Api.Security;

/// <summary>
/// Password hashing (ASP.NET Core Identity PBKDF2 format) and the password policy.
/// Accounts migrated from the Django archive keep their "pbkdf2_sha256$..." hash and are re-hashed on first sign-in.
/// </summary>
public sealed class PasswordService(IOptions<SecurityOptions> options)
{
    private readonly PasswordHasher<User> _hasher = new();
    private readonly int _minLength = Math.Max(8, options.Value.PasswordMinLength);

    private static readonly HashSet<string> Common = new(StringComparer.OrdinalIgnoreCase)
    {
        "password", "password1", "password123", "passw0rd", "123456789", "1234567890", "qwerty123", "qwertyuiop",
        "welcome1", "welcome123", "admin123", "administrator", "letmein123", "iloveyou1", "abc123456", "changeme",
        "bangladesh", "dhaka1234", "bank12345", "archive123",
    };

    public string Hash(User user, string password) => _hasher.HashPassword(user, password);

    /// <returns>Ok: the password matches. NeedsRehash: store a fresh hash.</returns>
    public (bool Ok, bool NeedsRehash) Verify(User user, string password)
    {
        if (string.IsNullOrEmpty(user.PasswordHash) || string.IsNullOrEmpty(password)) return (false, false);
        if (user.PasswordHash.StartsWith("pbkdf2_sha256$", StringComparison.Ordinal))
            return (VerifyDjango(user.PasswordHash, password), true);
        try
        {
            var result = _hasher.VerifyHashedPassword(user, user.PasswordHash, password);
            return (result != PasswordVerificationResult.Failed, result == PasswordVerificationResult.SuccessRehashNeeded);
        }
        catch (FormatException)
        {
            return (false, false);
        }
    }

    private static bool VerifyDjango(string encoded, string password)
    {
        var parts = encoded.Split('$', 4);
        if (parts.Length != 4 || !int.TryParse(parts[1], out var iterations)) return false;
        byte[] expected;
        try { expected = Convert.FromBase64String(parts[3]); }
        catch (FormatException) { return false; }
        var actual = Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(password), Encoding.UTF8.GetBytes(parts[2]),
            iterations, HashAlgorithmName.SHA256, expected.Length);
        return CryptographicOperations.FixedTimeEquals(actual, expected);
    }

    public string PolicyText =>
        $"At least {_minLength} characters, with three of: upper-case, lower-case, digit, symbol. " +
        "Not a common password and not similar to your username or name.";

    public List<string> Validate(string password, string? userName = null, string? email = null, string? firstName = null)
    {
        var errors = new List<string>();
        if (string.IsNullOrEmpty(password) || password.Length < _minLength)
            errors.Add($"The password must contain at least {_minLength} characters.");
        password ??= "";
        var classes = new[]
        {
            password.Any(char.IsUpper), password.Any(char.IsLower), password.Any(char.IsDigit),
            password.Any(c => !char.IsLetterOrDigit(c)),
        }.Count(x => x);
        if (classes < 3) errors.Add("Use at least three of: upper-case letters, lower-case letters, digits and symbols.");
        if (password.All(char.IsDigit)) errors.Add("The password cannot be entirely numeric.");
        if (Common.Contains(password)) errors.Add("This password is too common.");
        foreach (var attr in new[] { userName, email?.Split('@')[0], firstName })
        {
            if (string.IsNullOrWhiteSpace(attr) || attr.Length < 3) continue;
            if (password.Contains(attr, StringComparison.OrdinalIgnoreCase))
            {
                errors.Add("The password is too similar to your personal details.");
                break;
            }
        }
        return errors;
    }

    /// <summary>Random temporary password that always satisfies the policy.</summary>
    public string Generate(int length = 14)
    {
        const string upper = "ABCDEFGHJKLMNPQRSTUVWXYZ", lower = "abcdefghijkmnpqrstuvwxyz", digits = "23456789", symbols = "!@#$%&*";
        var all = upper + lower + digits;
        var chars = new List<char>
        {
            upper[RandomNumberGenerator.GetInt32(upper.Length)], lower[RandomNumberGenerator.GetInt32(lower.Length)],
            digits[RandomNumberGenerator.GetInt32(digits.Length)], symbols[RandomNumberGenerator.GetInt32(symbols.Length)],
        };
        while (chars.Count < Math.Max(length, _minLength + 2)) chars.Add(all[RandomNumberGenerator.GetInt32(all.Length)]);
        return new string(chars.OrderBy(_ => RandomNumberGenerator.GetInt32(int.MaxValue)).ToArray());
    }
}
