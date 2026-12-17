using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using CadernoAtlas.Api.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

// Recuperação administrativa (P1) e revogação/restauração (P2),
// incluindo a interação entre elas: recuperar a senha nunca
// desfaz uma revogação. Compartilha a coleção das variáveis de
// ambiente do processo com os demais testes administrativos.
[Collection("VariaveisProprietario")]
public sealed class GestaoAdministrativaContaTests : IDisposable
{
    private const string Email = "convidada@cadernoatlas.local";
    private const string SenhaOriginal = "Original!2026";
    private const string SenhaNova = "TemporariaNova!2026";

    private readonly SqliteConnection _conexao;
    private readonly ServiceProvider _services;
    private readonly string? _emailAnterior;
    private readonly string? _senhaAnterior;

    public GestaoAdministrativaContaTests()
    {
        _emailAnterior = Environment.GetEnvironmentVariable(
            ProvisionamentoUsuario.VariavelEmail);
        _senhaAnterior = Environment.GetEnvironmentVariable(
            RedefinicaoSenhaUsuario.VariavelSenhaTemporariaNova);

        _conexao = new SqliteConnection("Data Source=:memory:");
        _conexao.Open();

        var services = new ServiceCollection();
        services.AddLogging();
        // Espelha o ramo administrativo do Program.cs: token
        // providers só aqui, com DataProtection efêmero.
        services.AddDataProtection();
        services.AddDbContext<AppDbContext>(options =>
            options.UseSqlite(_conexao));
        services.AddIdentityCore<Usuario>(options =>
            {
                options.User.RequireUniqueEmail = true;
                options.SignIn.RequireConfirmedEmail = false;
                options.Lockout.AllowedForNewUsers = true;
                options.Lockout.MaxFailedAccessAttempts = 5;
                options.Lockout.DefaultLockoutTimeSpan =
                    TimeSpan.FromMinutes(5);
            })
            .AddEntityFrameworkStores<AppDbContext>()
            .AddDefaultTokenProviders();

        _services = services.BuildServiceProvider();

        using var scope = _services.CreateScope();
        scope.ServiceProvider
            .GetRequiredService<AppDbContext>()
            .Database.EnsureCreated();
    }

    [Fact]
    public async Task Redefinir_SemVariaveis_RetornaErro()
    {
        await CriarContaAsync();
        DefinirVariaveis(email: null, senha: null);

        var resultado = await RedefinicaoSenhaUsuario
            .ExecutarAsync(_services);

        Assert.Equal(1, resultado);
        Assert.True(await SenhaConfereAsync(SenhaOriginal));
    }

    [Fact]
    public async Task Redefinir_ContaInexistente_RetornaErro()
    {
        DefinirVariaveis(Email, SenhaNova);

        var resultado = await RedefinicaoSenhaUsuario
            .ExecutarAsync(_services);

        Assert.Equal(1, resultado);
    }

    [Fact]
    public async Task Redefinir_SenhaFraca_NaoAlteraNada()
    {
        await CriarContaAsync();
        await BloquearTemporariamenteAsync();
        DefinirVariaveis(Email, "fraca");

        var resultado = await RedefinicaoSenhaUsuario
            .ExecutarAsync(_services);

        Assert.Equal(1, resultado);
        Assert.True(await SenhaConfereAsync(SenhaOriginal));
        var usuario = await ObterUsuarioAsync();
        Assert.NotNull(usuario.LockoutEnd);
        Assert.True(usuario.AccessFailedCount > 0);
    }

    [Fact]
    public async Task Redefinir_Sucesso_TrocaSenhaELimpaBloqueioTemporario()
    {
        await CriarContaAsync();
        await BloquearTemporariamenteAsync();
        var stampAnterior = (await ObterUsuarioAsync()).SecurityStamp;
        DefinirVariaveis(Email, SenhaNova);

        var resultado = await RedefinicaoSenhaUsuario
            .ExecutarAsync(_services);

        Assert.Equal(0, resultado);
        Assert.False(await SenhaConfereAsync(SenhaOriginal));
        Assert.True(await SenhaConfereAsync(SenhaNova));
        var usuario = await ObterUsuarioAsync();
        Assert.Null(usuario.LockoutEnd);
        Assert.Equal(0, usuario.AccessFailedCount);
        Assert.NotEqual(stampAnterior, usuario.SecurityStamp);
    }

    [Fact]
    public async Task Revogar_BloqueiaERestaurar_Libera()
    {
        await CriarContaAsync();
        DefinirVariaveis(Email, senha: null);
        var stampAnterior = (await ObterUsuarioAsync()).SecurityStamp;

        var revogacao = await AcessoAdministrativoUsuario
            .RevogarAsync(_services);

        Assert.Equal(0, revogacao);
        var revogado = await ObterUsuarioAsync();
        Assert.True(AcessoAdministrativoUsuario.EstaRevogado(revogado));
        Assert.True(revogado.LockoutEnabled);
        Assert.NotEqual(stampAnterior, revogado.SecurityStamp);

        var restauracao = await AcessoAdministrativoUsuario
            .RestaurarAsync(_services);

        Assert.Equal(0, restauracao);
        var restaurado = await ObterUsuarioAsync();
        Assert.False(
            AcessoAdministrativoUsuario.EstaRevogado(restaurado));
        Assert.Null(restaurado.LockoutEnd);
        Assert.Equal(0, restaurado.AccessFailedCount);
        // Restaurar não redefine a senha.
        Assert.True(await SenhaConfereAsync(SenhaOriginal));
    }

    [Fact]
    public async Task RevogarERestaurar_Idempotentes()
    {
        await CriarContaAsync();
        DefinirVariaveis(Email, senha: null);

        Assert.Equal(
            0,
            await AcessoAdministrativoUsuario.RestaurarAsync(_services));
        Assert.Equal(
            0,
            await AcessoAdministrativoUsuario.RevogarAsync(_services));
        var stampRevogado = (await ObterUsuarioAsync()).SecurityStamp;
        Assert.Equal(
            0,
            await AcessoAdministrativoUsuario.RevogarAsync(_services));
        // Segunda revogação não altera nada, nem o stamp.
        Assert.Equal(
            stampRevogado,
            (await ObterUsuarioAsync()).SecurityStamp);
        Assert.Equal(
            0,
            await AcessoAdministrativoUsuario.RestaurarAsync(_services));
        Assert.Equal(
            0,
            await AcessoAdministrativoUsuario.RestaurarAsync(_services));
    }

    [Fact]
    public async Task Revogar_ContaInexistente_RetornaErro()
    {
        DefinirVariaveis(Email, senha: null);

        Assert.Equal(
            1,
            await AcessoAdministrativoUsuario.RevogarAsync(_services));
        Assert.Equal(
            1,
            await AcessoAdministrativoUsuario.RestaurarAsync(_services));
    }

    [Fact]
    public async Task Redefinir_ContaRevogada_NaoReativaAcesso()
    {
        await CriarContaAsync();
        DefinirVariaveis(Email, SenhaNova);
        Assert.Equal(
            0,
            await AcessoAdministrativoUsuario.RevogarAsync(_services));

        var resultado = await RedefinicaoSenhaUsuario
            .ExecutarAsync(_services);

        // A senha é redefinida, mas a revogação permanece: só a
        // restauração libera o acesso.
        Assert.Equal(0, resultado);
        Assert.True(await SenhaConfereAsync(SenhaNova));
        var usuario = await ObterUsuarioAsync();
        Assert.True(AcessoAdministrativoUsuario.EstaRevogado(usuario));
        Assert.Equal(
            AcessoAdministrativoUsuario.LockoutEndRevogacao,
            usuario.LockoutEnd);

        Assert.Equal(
            0,
            await AcessoAdministrativoUsuario.RestaurarAsync(_services));
        Assert.False(AcessoAdministrativoUsuario.EstaRevogado(
            await ObterUsuarioAsync()));
        Assert.True(await SenhaConfereAsync(SenhaNova));
    }

    private async Task CriarContaAsync()
    {
        using var scope = _services.CreateScope();
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();

        var usuario = new Usuario
        {
            UserName = Email,
            Email = Email,
            EmailConfirmed = false
        };

        var resultado = await userManager.CreateAsync(
            usuario, SenhaOriginal);
        Assert.True(resultado.Succeeded);
    }

    private async Task BloquearTemporariamenteAsync()
    {
        using var scope = _services.CreateScope();
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();
        var usuario = await userManager.FindByEmailAsync(Email);
        Assert.NotNull(usuario);

        // Bloqueio temporário típico de tentativas incorretas:
        // minutos, muito abaixo do valor reservado de revogação.
        usuario.AccessFailedCount = 5;
        usuario.LockoutEnd = DateTimeOffset.UtcNow.AddMinutes(5);
        var resultado = await userManager.UpdateAsync(usuario);
        Assert.True(resultado.Succeeded);
    }

    private async Task<Usuario> ObterUsuarioAsync()
    {
        using var scope = _services.CreateScope();
        var usuario = await scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>()
            .FindByEmailAsync(Email);
        Assert.NotNull(usuario);
        return usuario;
    }

    private async Task<bool> SenhaConfereAsync(string senha)
    {
        using var scope = _services.CreateScope();
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();
        var usuario = await userManager.FindByEmailAsync(Email);
        Assert.NotNull(usuario);
        return await userManager.CheckPasswordAsync(usuario, senha);
    }

    private void DefinirVariaveis(string? email, string? senha)
    {
        Environment.SetEnvironmentVariable(
            ProvisionamentoUsuario.VariavelEmail, email);
        Environment.SetEnvironmentVariable(
            RedefinicaoSenhaUsuario.VariavelSenhaTemporariaNova,
            senha);
    }

    public void Dispose()
    {
        DefinirVariaveis(_emailAnterior, _senhaAnterior);
        _services.Dispose();
        _conexao.Dispose();
    }
}
