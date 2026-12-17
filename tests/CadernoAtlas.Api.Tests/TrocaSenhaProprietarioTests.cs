using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using CadernoAtlas.Api.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

// Compartilha a coleção com ProvisionamentoProprietarioTests: os
// dois usam variáveis de ambiente do processo e não podem rodar em
// paralelo.
[Collection("VariaveisProprietario")]
public sealed class TrocaSenhaProprietarioTests : IDisposable
{
    private const string Email = "proprietario@cadernoatlas.local";
    private const string SenhaAtual = "SenhaDeTeste!2026";
    private const string SenhaNova = "NovaSenhaDeTeste!2026";

    private readonly SqliteConnection _conexao;
    private readonly ServiceProvider _services;
    private readonly string? _emailAnterior;
    private readonly string? _senhaAtualAnterior;
    private readonly string? _senhaNovaAnterior;

    public TrocaSenhaProprietarioTests()
    {
        _emailAnterior = Environment.GetEnvironmentVariable(
            ProvisionamentoProprietario.VariavelEmail);
        _senhaAtualAnterior = Environment.GetEnvironmentVariable(
            TrocaSenhaProprietario.VariavelSenhaAtual);
        _senhaNovaAnterior = Environment.GetEnvironmentVariable(
            TrocaSenhaProprietario.VariavelSenhaNova);

        _conexao = new SqliteConnection("Data Source=:memory:");
        _conexao.Open();

        var services = new ServiceCollection();
        services.AddLogging();
        services.AddDbContext<AppDbContext>(options =>
            options.UseSqlite(_conexao));
        services.AddIdentityCore<Usuario>(options =>
            {
                options.User.RequireUniqueEmail = true;
                options.SignIn.RequireConfirmedEmail = false;
            })
            .AddEntityFrameworkStores<AppDbContext>();

        _services = services.BuildServiceProvider();

        using var scope = _services.CreateScope();
        scope.ServiceProvider
            .GetRequiredService<AppDbContext>()
            .Database.EnsureCreated();
    }

    [Fact]
    public async Task Executar_TrocaValida_NovaFuncionaEAntigaNao()
    {
        var stampAnterior = await CriarContaAsync();
        DefinirVariaveis(Email, SenhaAtual, SenhaNova);

        var resultado = await TrocaSenhaProprietario
            .ExecutarAsync(_services);

        Assert.Equal(0, resultado);
        Assert.False(await SenhaConfereAsync(SenhaAtual));
        Assert.True(await SenhaConfereAsync(SenhaNova));

        // ChangePasswordAsync atualiza o security stamp: cookies
        // antigos caem na próxima revalidação.
        using var scope = _services.CreateScope();
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();
        var usuario = await userManager.FindByEmailAsync(Email);
        Assert.NotNull(usuario);
        Assert.NotEqual(stampAnterior, usuario.SecurityStamp);
    }

    [Fact]
    public async Task Executar_SenhaAtualIncorreta_NaoAlteraNada()
    {
        await CriarContaAsync();
        DefinirVariaveis(Email, "SenhaErrada!2026", SenhaNova);

        var resultado = await TrocaSenhaProprietario
            .ExecutarAsync(_services);

        Assert.Equal(1, resultado);
        Assert.True(await SenhaConfereAsync(SenhaAtual));
        Assert.False(await SenhaConfereAsync(SenhaNova));
    }

    [Fact]
    public async Task Executar_ContaInexistente_RetornaErro()
    {
        DefinirVariaveis(
            "ninguem@cadernoatlas.local", SenhaAtual, SenhaNova);

        var resultado = await TrocaSenhaProprietario
            .ExecutarAsync(_services);

        Assert.Equal(1, resultado);
    }

    [Fact]
    public async Task Executar_SenhaNovaFraca_NaoAlteraNada()
    {
        await CriarContaAsync();
        DefinirVariaveis(Email, SenhaAtual, "fraca");

        var resultado = await TrocaSenhaProprietario
            .ExecutarAsync(_services);

        Assert.Equal(1, resultado);
        Assert.True(await SenhaConfereAsync(SenhaAtual));
    }

    [Fact]
    public async Task Executar_SemVariaveis_RetornaErro()
    {
        await CriarContaAsync();
        DefinirVariaveis(email: null, senhaAtual: null, senhaNova: null);

        var resultado = await TrocaSenhaProprietario
            .ExecutarAsync(_services);

        Assert.Equal(1, resultado);
        Assert.True(await SenhaConfereAsync(SenhaAtual));
    }

    [Theory]
    [InlineData(true, true, true)]
    [InlineData(true, false, false)]
    [InlineData(false, true, false)]
    [InlineData(false, false, false)]
    public void ModosConflitam_SomenteComAmbosAtivos(
        bool provisionar, bool trocarSenha, bool esperado)
    {
        Assert.Equal(
            esperado,
            TrocaSenhaProprietario.ModosConflitam(
                provisionar, trocarSenha));
    }

    private async Task<string?> CriarContaAsync()
    {
        using var scope = _services.CreateScope();
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();

        var usuario = new Usuario
        {
            UserName = Email,
            Email = Email,
            EmailConfirmed = true
        };

        var resultado = await userManager.CreateAsync(
            usuario, SenhaAtual);
        Assert.True(resultado.Succeeded);

        return usuario.SecurityStamp;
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

    private void DefinirVariaveis(
        string? email, string? senhaAtual, string? senhaNova)
    {
        Environment.SetEnvironmentVariable(
            ProvisionamentoProprietario.VariavelEmail, email);
        Environment.SetEnvironmentVariable(
            TrocaSenhaProprietario.VariavelSenhaAtual, senhaAtual);
        Environment.SetEnvironmentVariable(
            TrocaSenhaProprietario.VariavelSenhaNova, senhaNova);
    }

    public void Dispose()
    {
        DefinirVariaveis(
            _emailAnterior, _senhaAtualAnterior, _senhaNovaAnterior);
        _services.Dispose();
        _conexao.Dispose();
    }
}
