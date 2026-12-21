using System.Security.Cryptography;
using BankArchive.Api.Infrastructure;
using Microsoft.Extensions.Options;

namespace BankArchive.Api.Services;

/// <summary>
/// Archived files live outside the web root and are only delivered through DocumentsController, which checks
/// permissions and writes the activity log. Stored names are random, so a path never reveals a document name.
/// </summary>
public sealed class FileStorage
{
    public string DocumentsRoot { get; }
    public string AvatarsRoot { get; }

    public FileStorage(IOptions<StorageOptions> options, IWebHostEnvironment env)
    {
        DocumentsRoot = Path.GetFullPath(Path.Combine(env.ContentRootPath, options.Value.DocumentsPath));
        AvatarsRoot = Path.GetFullPath(Path.Combine(env.ContentRootPath, options.Value.AvatarsPath));
        Directory.CreateDirectory(DocumentsRoot);
        Directory.CreateDirectory(AvatarsRoot);
    }

    /// <summary>Saves an upload under documents/yyyy/MM/dd/. Returns the relative path and SHA-256.</summary>
    public async Task<(string RelativePath, string Sha256)> SaveDocumentAsync(IFormFile file, string extension, CancellationToken ct)
    {
        var today = DateTime.UtcNow;
        var relative = Path.Combine(today.ToString("yyyy"), today.ToString("MM"), today.ToString("dd"),
            $"{Guid.NewGuid():N}.{extension}").Replace('\\', '/');
        var full = Resolve(DocumentsRoot, relative);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        await using var target = new FileStream(full, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, useAsync: true);
        using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        await using var source = file.OpenReadStream();
        var buffer = new byte[81920];
        int read;
        while ((read = await source.ReadAsync(buffer, ct)) > 0)
        {
            sha.AppendData(buffer, 0, read);
            await target.WriteAsync(buffer.AsMemory(0, read), ct);
        }
        return (relative, Convert.ToHexString(sha.GetHashAndReset()).ToLowerInvariant());
    }

    public string? DocumentPath(string? relative)
    {
        if (string.IsNullOrEmpty(relative)) return null;
        var full = Resolve(DocumentsRoot, relative);
        return File.Exists(full) ? full : null;
    }

    public void DeleteDocument(string? relative)
    {
        var full = DocumentPath(relative);
        if (full != null) File.Delete(full);
    }

    public async Task<string> SaveAvatarAsync(IFormFile file, string extension, CancellationToken ct)
    {
        var name = $"{Guid.NewGuid():N}.{extension}";
        await using var target = new FileStream(Resolve(AvatarsRoot, name), FileMode.CreateNew);
        await file.CopyToAsync(target, ct);
        return name;
    }

    public void DeleteAvatar(string? name)
    {
        if (string.IsNullOrEmpty(name)) return;
        var full = Resolve(AvatarsRoot, name);
        if (File.Exists(full)) File.Delete(full);
    }

    /// <summary>Joins a stored relative path to its root and refuses anything that escapes the root.</summary>
    private static string Resolve(string root, string relative)
    {
        var full = Path.GetFullPath(Path.Combine(root, relative));
        if (!full.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Invalid storage path.");
        return full;
    }
}
