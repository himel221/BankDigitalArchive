using System.Text.Json;
using System.Threading.RateLimiting;
using BankArchive.Api.Data;
using BankArchive.Api.Infrastructure;
using BankArchive.Api.Security;
using BankArchive.Api.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.FileProviders;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;

// ----------------------------------------------------------------------------- options
builder.Services.Configure<ArchiveOptions>(config.GetSection("Archive"));
builder.Services.Configure<SecurityOptions>(config.GetSection("Security"));
builder.Services.Configure<JwtOptions>(config.GetSection("Jwt"));
builder.Services.Configure<StorageOptions>(config.GetSection("Storage"));
builder.Services.Configure<SeedOptions>(config.GetSection("Seed"));
var jwt = config.GetSection("Jwt").Get<JwtOptions>() ?? new JwtOptions();
var archive = config.GetSection("Archive").Get<ArchiveOptions>() ?? new ArchiveOptions();

// ----------------------------------------------------------------------------- data
builder.Services.AddDbContext<ArchiveDbContext>(o => o.UseSqlServer(
    config.GetConnectionString("Archive") ?? throw new InvalidOperationException("ConnectionStrings:Archive is not set.")));

// ----------------------------------------------------------------------------- services
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<CurrentUser>();
builder.Services.AddScoped<ICurrentUser>(sp => sp.GetRequiredService<CurrentUser>());
builder.Services.AddScoped<RbacService>();
builder.Services.AddScoped<AccessScope>();
builder.Services.AddScoped<AuditService>();
builder.Services.AddScoped<Notifier>();
builder.Services.AddScoped<DbSeeder>();
builder.Services.AddSingleton<PasswordService>();
builder.Services.AddSingleton<TokenService>();
builder.Services.AddSingleton<FileStorage>();
builder.Services.AddSingleton<Clock>();

// ----------------------------------------------------------------------------- authentication
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o =>
    {
        o.MapInboundClaims = false;
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true, ValidIssuer = jwt.Issuer,
            ValidateAudience = true, ValidAudience = jwt.Audience,
            ValidateIssuerSigningKey = true, IssuerSigningKey = TokenService.SigningKey(jwt),
            ValidateLifetime = true, ClockSkew = TimeSpan.FromSeconds(30),
        };
        o.Events = new JwtBearerEvents
        {
            OnTokenValidated = SessionValidator.OnTokenValidated,
            OnChallenge = SessionValidator.OnChallenge,
        };
    });

// Default deny: every endpoint needs a signed-in user unless it says [AllowAnonymous].
builder.Services.AddAuthorization(o =>
    o.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy("auth", http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});

builder.Services.AddControllers(o => o.Filters.Add<MustChangePasswordFilter>())
    .AddJsonOptions(o => o.JsonSerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase);

var maxUploadBytes = (long)Math.Max(1, archive.MaxUploadMb) * 1024 * 1024 + 1024 * 1024;
builder.Services.Configure<FormOptions>(o => o.MultipartBodyLengthLimit = maxUploadBytes);
builder.WebHost.ConfigureKestrel(k => k.Limits.MaxRequestBodySize = maxUploadBytes);

var corsOrigins = config.GetSection("Cors:Origins").Get<string[]>() ?? Array.Empty<string>();
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
    p.WithOrigins(corsOrigins).AllowAnyHeader().AllowAnyMethod().WithExposedHeaders("Content-Disposition")));

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c =>
{
    c.SwaggerDoc("v1", new OpenApiInfo { Title = "Bank Digital Archive API", Version = "v1" });
    c.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        Type = SecuritySchemeType.Http, Scheme = "bearer", BearerFormat = "JWT", In = ParameterLocation.Header,
    });
    c.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        [new OpenApiSecurityScheme { Reference = new OpenApiReference { Type = ReferenceType.SecurityScheme, Id = "Bearer" } }] = Array.Empty<string>(),
    });
});

// Refuse to start when an endpoint has no access rule or names an unknown permission.
EndpointRbacVerifier.Verify(typeof(Program).Assembly);

var app = builder.Build();

// ----------------------------------------------------------------------------- database
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<ArchiveDbContext>();
    if (config.GetValue("Database:EnsureCreated", true)) await db.Database.EnsureCreatedAsync();
    await scope.ServiceProvider.GetRequiredService<DbSeeder>().SeedAsync();
}

// ----------------------------------------------------------------------------- pipeline
app.UseExceptionHandler(errorApp => errorApp.Run(async context =>
{
    var error = context.Features.Get<IExceptionHandlerFeature>()?.Error;
    app.Logger.LogError(error, "Unhandled error on {Path}", context.Request.Path);
    context.Response.StatusCode = StatusCodes.Status500InternalServerError;
    await context.Response.WriteAsJsonAsync(new
    {
        status = "error",
        message = "An unexpected error occurred. The incident has been logged.",
        traceId = context.TraceIdentifier,
    });
}));

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}
else
{
    app.UseHsts();
}

app.Use(async (context, next) =>
{
    var h = context.Response.Headers;
    h["X-Content-Type-Options"] = "nosniff";
    h["X-Frame-Options"] = "SAMEORIGIN";
    h["Referrer-Policy"] = "same-origin";
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    await next();
});

var storage = app.Services.GetRequiredService<FileStorage>();
// Only profile pictures are public files. Archived documents are never served statically.
app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = new PhysicalFileProvider(storage.AvatarsRoot),
    RequestPath = "/media/avatars",
});

// The React build (frontend/dist) can be copied to wwwroot to serve everything from one site.
app.UseDefaultFiles();
app.UseStaticFiles();

app.UseCors();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapFallback("/api/{**path}", [AllowAnonymous] () => Results.NotFound(new { status = "error", message = "Unknown API endpoint." }));
app.MapFallbackToFile("index.html").AllowAnonymous();

app.Run();

public partial class Program { }
