using Microsoft.Extensions.Hosting;
using System.Data.Common;
using System.Diagnostics.CodeAnalysis;
using CadernoAtlas.Api.Data;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using CadernoAtlas.Api.Services.ConcursosExternos;
using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Identity;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Options;

namespace CadernoAtlas.Api.Tests;

public sealed class CustomWebApplicationFactory
    : WebApplicationFactory<Program>
{
    private readonly TimeProvider? _timeProvider;
    private readonly IConcursoProvider? _concursoProvider;
    private readonly int? _limiteLogin;
    private readonly int? _limiteTrocarSenha;
    private readonly bool _forwardedHeaders;
    private readonly string? _proxyConhecido;
    private readonly string? _caminhoBanco;
    private readonly PasswordHasherContador? _contadorHash;
    private readonly bool _exigirEmailConfirmado;

    // Limites altos por padrão para o login e a troca de senha
    // reais das factories não estourarem as cotas; null usa o
    // valor de produção do appsettings, e os testes dos
    // limitadores pedem limites pequenos explicitamente.
    // caminhoBanco permite dois hosts sobre o mesmo SQLite em
    // arquivo.
    public CustomWebApplicationFactory(
        TimeProvider? timeProvider = null,
        bool bancoDisponivel = true,
        IConcursoProvider? concursoProvider = null,
        int? limiteLogin = 1000,
        bool forwardedHeaders = false,
        string? proxyConhecido = null,
        string? caminhoBanco = null,
        PasswordHasherContador? contadorHash = null,
        bool exigirEmailConfirmado = false,
        int? limiteTrocarSenha = 1000)
    {
        _timeProvider = timeProvider;
        BancoDisponivel = bancoDisponivel;
        _concursoProvider = concursoProvider;
        _limiteLogin = limiteLogin;
        _limiteTrocarSenha = limiteTrocarSenha;
        _forwardedHeaders = forwardedHeaders;
        _proxyConhecido = proxyConhecido;
        _caminhoBanco = caminhoBanco;
        _contadorHash = contadorHash;
        _exigirEmailConfirmado = exigirEmailConfirmado;
    }

    private bool BancoDisponivel { get; }

    protected override IHost CreateHost(IHostBuilder builder)
    {
        builder.ConfigureHostConfiguration(configuration =>
        {
            configuration.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["ConnectionStrings:DefaultConnection"] =
                        "Host=127.0.0.1;Port=5432;Database=cadernoatlas_test;Username=test;Password=test",

                    ["PlanejamentoSemanal:ChaveHmac"] =
                        "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="
                });
        });

        return base.CreateHost(builder);
    }

    public const string EmailTeste = "proprietario@cadernoatlas.local";
    public const string SenhaTeste = "Senha-Teste-123!";

    public const string EmailSegundoTeste = "segundo@cadernoatlas.local";
    public const string SenhaSegundoTeste = "Senha-Segundo-123!";

    // Guid da conta de teste, obtido do Identity em
    // InicializarBancoAsync; sementes usam este dono.
    public Guid UsuarioIdTeste { get; private set; }

    // Guid do segundo usuário, preenchido por
    // CriarSegundoUsuarioAsync; Guid.Empty enquanto ele não for
    // criado neste banco de teste. Quem precisa de B deve pedir
    // B explicitamente (opt-in), nunca usar este Guid antes.
    public Guid UsuarioIdSegundoTeste { get; private set; }

    public async Task InicializarBancoAsync()
    {
        using var scope = Services.CreateScope();

        var dbContext = scope.ServiceProvider
            .GetRequiredService<AppDbContext>();

        await dbContext.Database.EnsureCreatedAsync();

        // Conta proprietária de teste, criada pelo Identity como
        // no provisionamento real.
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();

        var existente = await userManager.FindByEmailAsync(EmailTeste);
        if (existente is not null)
        {
            UsuarioIdTeste = existente.Id;
            return;
        }

        {
            var resultado = await userManager.CreateAsync(
                new Usuario
                {
                    UserName = EmailTeste,
                    Email = EmailTeste,
                    EmailConfirmed = true,
                    Nome = "Proprietário de teste"
                },
                SenhaTeste);

            if (!resultado.Succeeded)
            {
                throw new InvalidOperationException(
                    "Falha ao criar a conta de teste: " +
                    string.Join("; ", resultado.Errors.Select(e => e.Description)));
            }
        }

        UsuarioIdTeste = (await userManager
            .FindByEmailAsync(EmailTeste))!.Id;
    }

    // Segundo usuário (B) para testes de acesso cruzado do E3,
    // criado só quando o teste pede: criar sempre mudaria o
    // estado inicial de testes sem relação com isolamento.
    // Idempotente: se a conta já existir, apenas registra o
    // Guid, sem alterar a senha existente.
    public async Task<Guid> CriarSegundoUsuarioAsync()
    {
        using var scope = Services.CreateScope();
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();

        var existente = await userManager
            .FindByEmailAsync(EmailSegundoTeste);
        if (existente is not null)
        {
            UsuarioIdSegundoTeste = existente.Id;
            return UsuarioIdSegundoTeste;
        }

        var resultado = await userManager.CreateAsync(
            new Usuario
            {
                UserName = EmailSegundoTeste,
                Email = EmailSegundoTeste,
                EmailConfirmed = true,
                Nome = "Segundo usuário de teste"
            },
            SenhaSegundoTeste);

        if (!resultado.Succeeded)
        {
            throw new InvalidOperationException(
                "Falha ao criar o segundo usuário de teste: " +
                string.Join(
                    "; ",
                    resultado.Errors.Select(e => e.Description)));
        }

        UsuarioIdSegundoTeste = (await userManager
            .FindByEmailAsync(EmailSegundoTeste))!.Id;
        return UsuarioIdSegundoTeste;
    }

    // Garante o segundo usuário e devolve cliente autenticado
    // pelo fluxo real login + CSRF, como CreateClient() para A.
    public async Task<HttpClient> CriarClienteSegundoUsuarioAsync()
    {
        await CriarSegundoUsuarioAsync();
        return CriarClienteAutenticado(
            EmailSegundoTeste, SenhaSegundoTeste);
    }

    // Clientes autenticados pelo fluxo real: o handler faz login,
    // obtém o token antiforgery e encaminha cookie e token nas
    // requisições seguintes, como o navegador faria.
    public new HttpClient CreateClient()
    {
        return CriarClienteAutenticado(EmailTeste, SenhaTeste);
    }

    // Cliente autenticado como outro usuário, para cenários de
    // acesso cruzado; a conta precisa existir no banco de teste.
    public HttpClient CriarClienteAutenticado(string email, string senha)
    {
        return base.CreateDefaultClient(
            new AutenticacaoTesteHandler(email, senha));
    }

    // Cliente sem autenticação, para os testes de 401.
    public HttpClient CriarClienteAnonimo()
    {
        // Sem o handler de autenticação e sem cookies automáticos:
        // o teste controla exatamente o que envia.
        var client = base.CreateDefaultClient();
        client.DefaultRequestHeaders.Clear();
        return client;
    }

    internal sealed class AutenticacaoTesteHandler(
        string email,
        string senha) : DelegatingHandler
    {
        private readonly SemaphoreSlim _loginLock = new(1, 1);
        private string? _cookieAutenticacao;
        private string? _cookieAntiforgery;
        private string? _tokenAntiforgery;

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            var caminho = request.RequestUri?.AbsolutePath ?? string.Empty;

            if (!caminho.StartsWith("/api/auth/", StringComparison.Ordinal)
                && !caminho.StartsWith("/health/", StringComparison.Ordinal)
                && !caminho.StartsWith("/_test/", StringComparison.Ordinal))
            {
                await GarantirLoginAsync(request, cancellationToken);
            }

            if (_cookieAutenticacao is not null)
            {
                var cookies = _cookieAntiforgery is null
                    ? _cookieAutenticacao
                    : $"{_cookieAutenticacao}; {_cookieAntiforgery}";
                request.Headers.TryAddWithoutValidation("Cookie", cookies);
            }

            if (_tokenAntiforgery is not null
                && request.Method != HttpMethod.Get
                && request.Method != HttpMethod.Head
                && request.Method != HttpMethod.Options)
            {
                request.Headers.TryAddWithoutValidation(
                    "X-CSRF-TOKEN", _tokenAntiforgery);
            }

            return await base.SendAsync(request, cancellationToken);
        }

        private async Task GarantirLoginAsync(
            HttpRequestMessage requestOriginal,
            CancellationToken cancellationToken)
        {
            if (_tokenAntiforgery is not null)
            {
                return;
            }

            await _loginLock.WaitAsync(cancellationToken);
            try
            {
                if (_tokenAntiforgery is not null)
                {
                    return;
                }

                var baseUri = new Uri(
                    requestOriginal.RequestUri!.GetLeftPart(UriPartial.Authority));

                using var login = new HttpRequestMessage(
                    HttpMethod.Post, new Uri(baseUri, "/api/auth/login"))
                {
                    Content = JsonContent.Create(new
                    {
                        email,
                        senha
                    })
                };
                using var respostaLogin =
                    await base.SendAsync(login, cancellationToken);
                respostaLogin.EnsureSuccessStatusCode();
                _cookieAutenticacao = ExtrairCookie(
                    respostaLogin, "CadernoAtlas.Auth");

                using var csrf = new HttpRequestMessage(
                    HttpMethod.Get, new Uri(baseUri, "/api/auth/csrf"));
                csrf.Headers.TryAddWithoutValidation(
                    "Cookie", _cookieAutenticacao);
                using var respostaCsrf =
                    await base.SendAsync(csrf, cancellationToken);
                respostaCsrf.EnsureSuccessStatusCode();
                _cookieAntiforgery = ExtrairCookie(
                    respostaCsrf, "CadernoAtlas.Antiforgery");

                var corpo = await respostaCsrf.Content
                    .ReadFromJsonAsync<JsonElement>(cancellationToken);
                _tokenAntiforgery = corpo.GetProperty("token").GetString();
            }
            finally
            {
                _loginLock.Release();
            }
        }

        private static string ExtrairCookie(
            HttpResponseMessage resposta, string nome)
        {
            foreach (var valor in resposta.Headers
                .GetValues("Set-Cookie"))
            {
                var par = valor.Split(';')[0];
                if (par.StartsWith(nome + "=", StringComparison.Ordinal))
                {
                    return par;
                }
            }

            throw new InvalidOperationException(
                $"Cookie {nome} não emitido.");
        }
    }

    protected override void ConfigureWebHost(
        IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");

        builder.UseSetting("Database:Host", "127.0.0.1");
        builder.UseSetting("Database:Port", "5432");
        builder.UseSetting("Database:Name", "cadernoatlas_test");
        builder.UseSetting("Database:Username", "test");
        builder.UseSetting("Database:Password", "test");
        builder.UseSetting("FusoHorario", "America/Sao_Paulo");

        if (_limiteLogin is not null)
        {
            builder.UseSetting(
                "RateLimiting:Login:PermitLimit",
                _limiteLogin.Value.ToString());
        }

        if (_limiteTrocarSenha is not null)
        {
            builder.UseSetting(
                "RateLimiting:TrocarSenha:PermitLimit",
                _limiteTrocarSenha.Value.ToString());
        }

        if (_forwardedHeaders)
        {
            builder.UseSetting(
                "Proxy:ForwardedHeadersEnabled", "true");
            if (_proxyConhecido is not null)
            {
                builder.UseSetting(
                    "Proxy:KnownProxies:0", _proxyConhecido);
            }
        }


        builder.ConfigureServices(services =>
        {
            if (_timeProvider is not null)
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton(_timeProvider);
            }

            services.RemoveAll<
                IDbContextOptionsConfiguration<AppDbContext>>();

            services.RemoveAll<
                DbContextOptions<AppDbContext>>();

            services.RemoveAll<AppDbContext>();
            services.RemoveAll<DbConnection>();

            services.AddSingleton<DbConnection>(_ =>
            {
                if (!BancoDisponivel)
                {
                    return new UnavailableDbConnection();
                }

                var connection = new SqliteConnection(
                    _caminhoBanco is null
                        ? "Data Source=:memory:"
                        : $"Data Source={_caminhoBanco}");

                connection.Open();

                return connection;
            });

            services.AddDbContext<AppDbContext>(
                (serviceProvider, options) =>
                {
                    var connection =
                        serviceProvider.GetRequiredService<DbConnection>();

                    options.UseSqlite(connection);
                });

            if (_contadorHash is not null)
            {
                // Decorador contador do hasher (hash fictício):
                // delega ao PasswordHasher real com as opções
                // configuradas, só contando as chamadas.
                var contador = _contadorHash;
                services.RemoveAll<IPasswordHasher<Usuario>>();
                services.AddScoped<IPasswordHasher<Usuario>>(
                    serviceProvider => new PasswordHasherContadorDecorador(
                        new PasswordHasher<Usuario>(
                            serviceProvider.GetRequiredService<
                                IOptions<PasswordHasherOptions>>()),
                        contador));
            }

            if (_exigirEmailConfirmado)
            {
                services.Configure<IdentityOptions>(options =>
                    options.SignIn.RequireConfirmedEmail = true);
            }

            if (_concursoProvider is not null)
            {
                services.RemoveAll<IConcursoProvider>();
                services.AddSingleton<IConcursoProvider>(_concursoProvider);
            }

            services.AddControllers()
                .AddApplicationPart(typeof(TestExceptionController).Assembly);
        });
    }

    private sealed class UnavailableDbConnection : DbConnection
    {
        [AllowNull]
        public override string ConnectionString
        {
            get => "Data Source=unavailable";
            set { }
        }

        public override string Database => "unavailable";

        public override string DataSource => "unavailable";

        public override string ServerVersion => "unavailable";

        public override System.Data.ConnectionState State =>
            System.Data.ConnectionState.Closed;

        public override void ChangeDatabase(string databaseName)
        {
            throw new InvalidOperationException(
                "A conexão de teste está indisponível.");
        }

        public override void Close()
        {
        }

        public override void Open()
        {
            throw new InvalidOperationException(
                "A conexão de teste está indisponível.");
        }

        protected override DbTransaction BeginDbTransaction(
            System.Data.IsolationLevel isolationLevel)
        {
            throw new InvalidOperationException(
                "A conexão de teste está indisponível.");
        }

        protected override DbCommand CreateDbCommand()
        {
            throw new InvalidOperationException(
                "A conexão de teste está indisponível.");
        }
    }
}


// Contador compartilhado das chamadas ao hasher, para a prova
// estrutural do hash fictício: Verify e Hash contados à parte
// (a geração inicial do hash fictício chama HashPassword uma
// vez na subida do host).
public sealed class PasswordHasherContador
{
    private int _verificacoes;
    private int _hashes;

    public int Verificacoes => Volatile.Read(ref _verificacoes);
    public int Hashes => Volatile.Read(ref _hashes);

    public void RegistrarVerificacao() =>
        Interlocked.Increment(ref _verificacoes);

    public void RegistrarHash() =>
        Interlocked.Increment(ref _hashes);

    public void Zerar()
    {
        Volatile.Write(ref _verificacoes, 0);
        Volatile.Write(ref _hashes, 0);
    }
}

internal sealed class PasswordHasherContadorDecorador(
    IPasswordHasher<Usuario> interno,
    PasswordHasherContador contador) : IPasswordHasher<Usuario>
{
    public string HashPassword(Usuario user, string password)
    {
        contador.RegistrarHash();
        return interno.HashPassword(user, password);
    }

    public PasswordVerificationResult VerifyHashedPassword(
        Usuario user, string hashedPassword, string providedPassword)
    {
        contador.RegistrarVerificacao();
        return interno.VerifyHashedPassword(
            user, hashedPassword, providedPassword);
    }
}
