using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;

namespace BankArchive.Api.Infrastructure;

public sealed record PageResult<T>(IReadOnlyList<T> Items, int Page, int PageSize, int Total, int TotalPages);

public static class Paging
{
    public static async Task<PageResult<T>> ToPageAsync<T>(this IQueryable<T> query, int page, int pageSize,
        int defaultSize = 25, CancellationToken ct = default)
    {
        pageSize = pageSize <= 0 ? defaultSize : Math.Clamp(pageSize, 10, 200);
        var total = await query.CountAsync(ct);
        var pages = Math.Max(1, (int)Math.Ceiling(total / (double)pageSize));
        page = Math.Clamp(page <= 0 ? 1 : page, 1, pages);
        var items = await query.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return new PageResult<T>(items, page, pageSize, total, pages);
    }

    public static PageResult<TOut> Map<TIn, TOut>(this PageResult<TIn> p, Func<TIn, TOut> map) =>
        new(p.Items.Select(map).ToList(), p.Page, p.PageSize, p.Total, p.TotalPages);
}

public static class Format
{
    public static string Size(long bytes)
    {
        double n = Math.Max(0, bytes);
        string[] units = { "B", "KB", "MB", "GB" };
        foreach (var unit in units)
        {
            if (n < 1024 || unit == "GB")
                return unit == "B" ? $"{n:0} B" : string.Create(CultureInfo.InvariantCulture, $"{n:0.0} {unit}");
            n /= 1024;
        }
        return string.Create(CultureInfo.InvariantCulture, $"{n:0.0} TB");
    }

    public static DateOnly? ParseDate(string? value) =>
        DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : null;

    public static string? Clean(string? value, int max = int.MaxValue)
    {
        var v = value?.Trim();
        if (string.IsNullOrEmpty(v)) return null;
        return v.Length > max ? v[..max] : v;
    }
}

/// <summary>Converts between UTC and the organisation's time zone for date filters and reports.</summary>
public sealed class Clock
{
    public TimeZoneInfo Zone { get; }

    public Clock(Microsoft.Extensions.Options.IOptions<ArchiveOptions> options)
    {
        try { Zone = TimeZoneInfo.FindSystemTimeZoneById(options.Value.TimeZone); }
        catch (Exception) { Zone = TimeZoneInfo.Utc; }
    }

    public DateTime LocalNow => TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, Zone);
    public DateTime ToLocal(DateTime utc) => TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), Zone);
    public DateTime ToUtc(DateTime local) => TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(local, DateTimeKind.Unspecified), Zone);

    /// <summary>UTC start of a local calendar day.</summary>
    public DateTime DayStartUtc(DateOnly day) => ToUtc(day.ToDateTime(TimeOnly.MinValue));

    public string Stamp(DateTime? utc) => utc.HasValue ? ToLocal(utc.Value).ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture) : "";
}

public static class UserAgentParser
{
    private static readonly (string Name, Regex Pattern)[] Browsers =
    {
        ("Edge", new Regex(@"Edg(?:e|A|iOS)?/([\d.]+)", RegexOptions.Compiled)),
        ("Opera", new Regex(@"OPR/([\d.]+)", RegexOptions.Compiled)),
        ("Chrome", new Regex(@"Chrome/([\d.]+)", RegexOptions.Compiled)),
        ("Firefox", new Regex(@"Firefox/([\d.]+)", RegexOptions.Compiled)),
        ("Safari", new Regex(@"Version/([\d.]+).*Safari", RegexOptions.Compiled)),
    };

    private static readonly (string Name, Regex Pattern)[] Systems =
    {
        ("Windows", new Regex("Windows NT", RegexOptions.Compiled)),
        ("Android", new Regex("Android", RegexOptions.Compiled)),
        ("iOS", new Regex("iPhone|iPad|iPod", RegexOptions.Compiled)),
        ("macOS", new Regex("Mac OS X", RegexOptions.Compiled)),
        ("Linux", new Regex("Linux", RegexOptions.Compiled)),
    };

    public static (string Browser, string Os, string Device) Parse(string? ua)
    {
        ua ??= "";
        var browser = "Other";
        foreach (var (name, pattern) in Browsers)
        {
            var m = pattern.Match(ua);
            if (m.Success) { browser = $"{name} {m.Groups[1].Value.Split('.')[0]}"; break; }
        }
        var os = Systems.FirstOrDefault(s => s.Pattern.IsMatch(ua)).Name ?? "Other";
        var l = ua.ToLowerInvariant();
        var device = l.Contains("ipad") || l.Contains("tablet") ? "Tablet"
            : l.Contains("mobi") || l.Contains("iphone") || l.Contains("android") ? "Mobile" : "Desktop";
        return (browser, os, device);
    }
}

public static class Csv
{
    /// <summary>Neutralise text a spreadsheet would run as a formula; phone numbers stay as they are.</summary>
    public static string Cell(object? value)
    {
        var text = value switch
        {
            null => "",
            bool b => b ? "Yes" : "No",
            IFormattable f => f.ToString(null, CultureInfo.InvariantCulture),
            _ => value.ToString() ?? "",
        };
        if (text.Length > 0 && (text[0] is '=' or '@' or '\t' or '\r'
                                || (text[0] is '+' or '-' && !Regex.IsMatch(text, @"^[+-][\d\s().-]*$"))))
            text = "'" + text;
        return text.Contains('"') || text.Contains(',') || text.Contains('\n') || text.Contains('\r')
            ? "\"" + text.Replace("\"", "\"\"") + "\"" : text;
    }

    public static byte[] Build(IEnumerable<string> header, IEnumerable<IEnumerable<object?>> rows)
    {
        var sb = new StringBuilder();
        sb.Append(string.Join(',', header.Select(Cell))).Append("\r\n");
        foreach (var row in rows) sb.Append(string.Join(',', row.Select(Cell))).Append("\r\n");
        var preamble = Encoding.UTF8.GetPreamble(); // BOM so Excel opens UTF-8 correctly
        var body = Encoding.UTF8.GetBytes(sb.ToString());
        return preamble.Concat(body).ToArray();
    }
}
