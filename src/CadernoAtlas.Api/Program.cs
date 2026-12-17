using CadernoAtlas.Api.Extensions;
using CadernoAtlas.Api.Models;
using CadernoAtlas.Api.Services.ConcursosExternos;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Interfaces;
using CadernoAtlas.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using System.Security.Cryptography;

var environmentName = Environment.GetEnvironmentVariable("DOTNET_ENVIRONMENT")
    ?? Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT");

if (string.Equals(
    environmentName,
    "Development",
    StringComparison.OrdinalIgnoreCase))
{
    DotNetEnv.Env.NoClobber().TraversePath().Load();
}

var builder = WebApplication.CreateBuilder(args);

// Modos administrativos: montam só banco e Identity, sem as
// validações de planejamento/HMAC e sem subir o servidor. Uso:
//   dotnet run --project .\src\CadernoAtlas.Api -- --provisionar-proprietario=true
//   dotnet run --project .\src\CadernoAtlas.Api -- --trocar-senha-proprietario=true
//   dotnet run --project .\src\CadernoAtlas.Api -- --provisionar-usuario=true
//   dotnet run --project .\src\CadernoAtlas.Api -- --redefinir-senha-usuario=true
//   dotnet run --project .\src\CadernoAtlas.Api -- --revogar-acesso-usuario=true
//   dotnet run --project .\src\CadernoAtlas.Api -- --restaurar-acesso-usuario=true
var provisionarProprietario =
    builder.Configuration.GetValue<bool>("provisionar-proprietario");
var trocarSenhaProprietario =
    builder.Configuration.GetValue<bool>("trocar-senha-proprietario");
var provisionarUsuario =
    builder.Configuration.GetValue<bool>("provisionar-usuario");
var redefinirSenhaUsuario =
    builder.Configuration.GetValue<bool>("redefinir-senha-usuario");
var revogarAcessoUsuario =
    builder.Configuration.GetValue<bool>("revogar-acesso-usuario");
var restaurarAcessoUsuario =
    builder.Configuration.GetValue<bool>("restaurar-acesso-usuario");

// Mutuamente exclusivos: com mais de um ativo, falha antes de
// acessar o banco.
if (ModosAdministrativos.Conflitam(
        provisionarProprietario,
        trocarSenhaProprietario,
        provisionarUsuario,
        redefinirSenhaUsuario,
        revogarAcessoUsuario,
        restaurarAcessoUsuario))
{
    Console.Error.WriteLine(
        "Use apenas um modo administrativo por vez: "
        + "--provisionar-proprietario, "
        + "--trocar-senha-proprietario, --provisionar-usuario, "
        + "--redefinir-senha-usuario, --revogar-acesso-usuario ou "
        + "--restaurar-acesso-usuario.");
    Environment.ExitCode = 1;
    return;
}

if (provisionarProprietario
    || trocarSenhaProprietario
    || provisionarUsuario
    || redefinirSenhaUsuario
    || revogarAcessoUsuario
    || restaurarAcessoUsuario)
{
    var connectionStringAdministrativo =
        builder.Configuration.GetConnectionString("DefaultConnection");

    if (string.IsNullOrWhiteSpace(connectionStringAdministrativo))
    {
        throw new InvalidOperationException(
            "A connection string 'DefaultConnection' não foi configurada.");
    }

    builder.Services.AddDbContext<AppDbContext>(options =>
        options.UseNpgsql(connectionStringAdministrativo));
    // Token providers só no ramo administrativo, para a
    // recuperação gerar e consumir o token no mesmo processo;
    // chaves efêmeras de DataProtection bastam para isso. O
    // registro principal da API não tem token providers nem
    // recuperação por e-mail.
    builder.Services.AddDataProtection();
    builder.Services.AddIdentityCore<Usuario>(options =>
        {
            options.User.RequireUniqueEmail = true;
            options.SignIn.RequireConfirmedEmail = false;
        })
        .AddEntityFrameworkStores<AppDbContext>()
        .AddDefaultTokenProviders();

    var appAdministrativo = builder.Build();

    Environment.ExitCode = provisionarProprietario
        ? await ProvisionamentoProprietario.ExecutarAsync(
            appAdministrativo.Services)
        : trocarSenhaProprietario
            ? await TrocaSenhaProprietario.ExecutarAsync(
                appAdministrativo.Services)
            : provisionarUsuario
                ? await ProvisionamentoUsuario.ExecutarAsync(
                    appAdministrativo.Services)
                : redefinirSenhaUsuario
                    ? await RedefinicaoSenhaUsuario.ExecutarAsync(
                        appAdministrativo.Services)
                    : revogarAcessoUsuario
                        ? await AcessoAdministrativoUsuario.RevogarAsync(
                            appAdministrativo.Services)
                        : await AcessoAdministrativoUsuario
                            .RestaurarAsync(
                                appAdministrativo.Services);
    return;
}

// Serviços da API.
// AddControllersWithViews registra o filtro de antiforgery, que
// AddControllers sozinho não registra; nenhuma view é usada.
builder.Services.AddControllersWithViews(options =>
{
    // Antiforgery em todos os métodos de escrita; o login é a
    // única exceção explícita (IgnoreAntiforgeryToken).
    options.Filters.Add(new AutoValidateAntiforgeryTokenAttribute());
});
builder.Services.AddOpenApi();
builder.Services.AddSingleton<TimeProvider>(TimeProvider.System);

// Fuso horário usado para determinar a data atual na priorização.
var fusoHorarioId = builder.Configuration["FusoHorario"]
    ?? throw new InvalidOperationException(
        "Configuração ausente: FusoHorario");

TimeZoneInfo fusoHorario;

try
{
    fusoHorario = TimeZoneInfo.FindSystemTimeZoneById(fusoHorarioId);
}
catch (TimeZoneNotFoundException)
{
    throw new InvalidOperationException(
        $"Fuso horário inválido: '{fusoHorarioId}'. " +
        "Use um identificador IANA válido, como 'America/Sao_Paulo'.");
}

builder.Services.AddSingleton(fusoHorario);
builder.Services.AddSingleton<PlanejadorSemanal>();
builder.Services.AddConcursosExternos(builder.Configuration);

var chaveHmac = builder.Configuration[
    "PlanejamentoSemanal:ChaveHmac"];

if (string.IsNullOrWhiteSpace(chaveHmac))
{
    throw new InvalidOperationException(
        "A chave HMAC do planejamento semanal não foi configurada.");
}

builder.Services.AddSingleton(
    new PlanejamentoSemanalPropostaIdService(chaveHmac));

// Scoped: a coordenação usa o AppDbContext da requisição.
builder.Services.AddScoped<
    IPlanejamentoSemanalService,
    PlanejamentoSemanalService>();
builder.Services.AddScoped<
    ISessaoEstudoService,
    SessaoEstudoService>();

var connectionString =
    builder.Configuration.GetConnectionString("DefaultConnection");

if (string.IsNullOrWhiteSpace(connectionString))
{
    throw new InvalidOperationException(
        "A connection string 'DefaultConnection' não foi configurada.");
}

// Registra o contexto com o provedor PostgreSQL.
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseNpgsql(connectionString));

// Identity com login por cookie (E2), sem UI, sem papéis e sem
// endpoints automáticos: não há cadastro público nesta etapa.
builder.Services.AddIdentityCore<Usuario>(options =>
    {
        options.User.RequireUniqueEmail = true;
        options.SignIn.RequireConfirmedEmail = false;
        options.Lockout.AllowedForNewUsers = true;
        options.Lockout.MaxFailedAccessAttempts = 5;
        options.Lockout.DefaultLockoutTimeSpan =
            TimeSpan.FromMinutes(5);
    })
    .AddEntityFrameworkStores<AppDbContext>()
    .AddSignInManager();

builder.Services
    .AddAuthentication(IdentityConstants.ApplicationScheme)
    .AddIdentityCookies();

// Hash fictício do login (D-RL-6): singleton só de
// armazenamento; a geração usa o hasher scoped dentro de um
// escopo explícito na inicialização, abaixo.
builder.Services.AddSingleton<HashFicticioLogin>();

builder.Services.ConfigureApplicationCookie(options =>
{
    options.Cookie.Name = "CadernoAtlas.Auth";
    options.Cookie.HttpOnly = true;
    options.Cookie.SameSite = SameSiteMode.Lax;
    // Secure sempre, exceto nos testes (HTTP em memória). Em
    // Development o acesso deve ser por HTTPS; qualquer exceção
    // para HTTP fica restrita a esse ambiente.
    options.Cookie.SecurePolicy =
        builder.Environment.IsEnvironment("Testing")
            ? CookieSecurePolicy.SameAsRequest
            : CookieSecurePolicy.Always;
    options.ExpireTimeSpan = TimeSpan.FromDays(7);
    options.SlidingExpiration = true;
    // API: 401/403 em vez de redirecionamento para página de login.
    options.Events.OnRedirectToLogin = context =>
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return Task.CompletedTask;
    };
    options.Events.OnRedirectToAccessDenied = context =>
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        return Task.CompletedTask;
    };
});

// Proteção por padrão: tudo exige autenticação, exceto o que for
// explicitamente anônimo (login e health checks).
builder.Services.AddAuthorization(options =>
{
    options.FallbackPolicy = new AuthorizationPolicyBuilder()
        .RequireAuthenticatedUser()
        .Build();
});

builder.Services.AddAntiforgery(options =>
{
    options.HeaderName = "X-CSRF-TOKEN";
    options.Cookie.Name = "CadernoAtlas.Antiforgery";
    options.Cookie.HttpOnly = true;
    options.Cookie.SameSite = SameSiteMode.Lax;
    options.Cookie.SecurePolicy =
        builder.Environment.IsEnvironment("Testing")
            ? CookieSecurePolicy.SameAsRequest
            : CookieSecurePolicy.Always;
});

// Problem Details para padronização de respostas de erro (RFC 7807).
builder.Services.AddProblemDetails();

// Rate limiting nativo: login por IP (D-E3-3) e troca da
// própria senha por usuário autenticado e IP, com configuração
// validada e falha rápida. Forwarded headers são opt-in com
// proxies declarados.
builder.Services.AdicionarRateLimitingLogin(builder.Configuration);
builder.Services.ConfigurarForwardedHeaders(builder.Configuration);

// Health Checks.
// - Liveness: verifica se o processo responde (sem dependências externas).
// - Readiness: verifica se a aplicação está pronta, incluindo a disponibilidade
//   do provedor configurado. Em produção usa PostgreSQL; nos testes de integração
//   (ambiente Testing) usa SQLite em memória configurado pela CustomWebApplicationFactory.
builder.Services.AddHealthChecks()
    .AddCheck("liveness", () => HealthCheckResult.Healthy(), tags: ["liveness"])
    .Add(new HealthCheckRegistration(
        "ready",
        sp =>
        {
            var dbContext = sp.GetRequiredService<AppDbContext>();
            return new ReadinessCheck(dbContext);
        },
        HealthStatus.Unhealthy,
        ["ready"],
        TimeSpan.FromSeconds(5)));

var app = builder.Build();

// Pipeline HTTP.

app.UseExceptionHandler();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();

    // Rota temporária para testar a conexão com o banco.
    app.MapGet(
        "/_dev/database-check",
        async (
            AppDbContext dbContext,
            CancellationToken cancellationToken) =>
        {
            var canConnect = await dbContext.Database
                .CanConnectAsync(cancellationToken);

            return Results.Json(
                new
                {
                    status = canConnect ? "ok" : "unavailable",
                    database = canConnect ? "connected" : "disconnected"
                },
                statusCode: canConnect
                    ? StatusCodes.Status200OK
                    : StatusCodes.Status503ServiceUnavailable
            );
        });
}


// Ordem explícita: forwarded headers (se ligados) corrigem IP
// e esquema antes de tudo; roteamento antes do limitador para
// a política de endpoint ser enxergada; autenticação antes do
// limitador para a partição da troca de senha enxergar as
// claims. O limitador continua antes da autorização e dos
// controllers, portanto antes de qualquer verificação de
// credencial no login ou na troca de senha.
if (RateLimitingLoginExtensions.ForwardedHeadersHabilitado(
        app.Configuration))
{
    app.UseForwardedHeaders();
}

if (!app.Environment.IsEnvironment("Testing"))
{
    app.UseHttpsRedirection();
}

app.UseRouting();
app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();

var healthCheckResponseWriter = async (
    HttpContext context,
    HealthReport report) =>
{
    context.Response.ContentType = "application/json; charset=utf-8";
    await context.Response.WriteAsJsonAsync(
        new { status = report.Status.ToString() },
        context.RequestAborted);
};

app.MapHealthChecks(
    "/health/live",
    new HealthCheckOptions
    {
        Predicate = check => check.Tags.Contains("liveness"),
        ResponseWriter = healthCheckResponseWriter
    }).AllowAnonymous();

app.MapHealthChecks(
    "/health/ready",
    new HealthCheckOptions
    {
        Predicate = check => check.Tags.Contains("ready"),
        ResponseWriter = healthCheckResponseWriter
    }).AllowAnonymous();

// Inicialização antecipada do hash fictício, antes de atender
// requisições: a primeira tentativa sem verificação real não
// paga o custo adicional de gerar o hash. A senha é aleatória
// criptográfica e descartada; conhecer o hash não ajuda, pois
// o resultado da verificação é sempre descartado.
using (var escopoHashFicticio = app.Services.CreateScope())
{
    var hasher = escopoHashFicticio.ServiceProvider
        .GetRequiredService<IPasswordHasher<Usuario>>();
    var senhaAleatoria = Convert.ToBase64String(
        RandomNumberGenerator.GetBytes(32));
    app.Services.GetRequiredService<HashFicticioLogin>()
        .Inicializar(hasher.HashPassword(new Usuario(), senhaAleatoria));
}

app.MapControllers();

// Rotas inexistentes respondem 404, sem vazar para o login
// (ex.: /register não existe nesta etapa).
app.MapFallback(() => Results.NotFound()).AllowAnonymous();

app.Run();

public partial class Program { }

internal sealed class ReadinessCheck(AppDbContext dbContext) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(
        HealthCheckContext context,
        CancellationToken cancellationToken = default)
    {
        var canConnect = await dbContext.Database
            .CanConnectAsync(cancellationToken);

        return canConnect
            ? HealthCheckResult.Healthy()
            : HealthCheckResult.Unhealthy();
    }
}