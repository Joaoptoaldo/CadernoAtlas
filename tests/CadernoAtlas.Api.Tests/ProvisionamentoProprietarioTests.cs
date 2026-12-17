using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using CadernoAtlas.Api.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

// Compartilha a coleção com TrocaSenhaProprietarioTests: os dois
// usam variáveis de ambiente do processo e não podem rodar em
// paralelo.
[Collection("VariaveisProprietario")]
public sealed class ProvisionamentoProprietarioTests : IDisposable
{
    private readonly SqliteConnection _conexao;
    private readonly ServiceProvider _services;
    private readonly string? _emailAnterior;
    private readonly string? _senhaAnterior;
    private readonly string? _nomeAnterior;

    public ProvisionamentoProprietarioTests()
    {
        _emailAnterior = Environment.GetEnvironmentVariable(
            ProvisionamentoProprietario.VariavelEmail);
        _senhaAnterior = Environment.GetEnvironmentVariable(
            ProvisionamentoProprietario.VariavelSenha);
        _nomeAnterior = Environment.GetEnvironmentVariable(
            ProvisionamentoProprietario.VariavelNome);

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
    public async Task Executar_SemVariaveis_RetornaErroENaoCriaUsuario()
    {
        DefinirVariaveis(email: null, senha: null, nome: null);

        var resultado = await ProvisionamentoProprietario
            .ExecutarAsync(_services);

        Assert.Equal(1, resultado);
        Assert.Equal(0, await ContarUsuariosAsync());
    }

    [Fact]
    public async Task Executar_CriaContaConfirmadaComNome()
    {
        DefinirVariaveis(
            "proprietario@cadernoatlas.local",
            "SenhaDeTeste!2026",
            "Proprietario Teste");

        var resultado = await ProvisionamentoProprietario
            .ExecutarAsync(_services);

        Assert.Equal(0, resultado);

        using var scope = _services.CreateScope();
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();
        var usuario = await userManager.FindByEmailAsync(
            "proprietario@cadernoatlas.local");

        Assert.NotNull(usuario);
        Assert.Equal("proprietario@cadernoatlas.local", usuario.UserName);
        Assert.True(usuario.EmailConfirmed);
        Assert.Equal("Proprietario Teste", usuario.Nome);
        Assert.True(await userManager.CheckPasswordAsync(
            usuario, "SenhaDeTeste!2026"));
    }

    [Fact]
    public async Task Executar_SegundaVez_EhIdempotente()
    {
        DefinirVariaveis(
            "proprietario@cadernoatlas.local",
            "SenhaDeTeste!2026",
            nome: null);

        var primeiro = await ProvisionamentoProprietario
            .ExecutarAsync(_services);
        var segundo = await ProvisionamentoProprietario
            .ExecutarAsync(_services);

        Assert.Equal(0, primeiro);
        Assert.Equal(0, segundo);
        Assert.Equal(1, await ContarUsuariosAsync());
    }

    [Fact]
    public async Task Executar_SenhaFraca_RetornaErroENaoCriaUsuario()
    {
        DefinirVariaveis(
            "proprietario@cadernoatlas.local",
            "fraca",
            nome: null);

        var resultado = await ProvisionamentoProprietario
            .ExecutarAsync(_services);

        Assert.Equal(1, resultado);
        Assert.Equal(0, await ContarUsuariosAsync());
    }

    [Fact]
    public async Task Modelo_EmailNormalizadoDuplicado_ViolaIndiceUnico()
    {
        using var scope = _services.CreateScope();
        var dbContext = scope.ServiceProvider
            .GetRequiredService<AppDbContext>();

        dbContext.Users.Add(new Usuario
        {
            UserName = "um@cadernoatlas.local",
            NormalizedUserName = "UM@CADERNOATLAS.LOCAL",
            Email = "um@cadernoatlas.local",
            NormalizedEmail = "MESMO@CADERNOATLAS.LOCAL"
        });
        await dbContext.SaveChangesAsync();

        dbContext.Users.Add(new Usuario
        {
            UserName = "dois@cadernoatlas.local",
            NormalizedUserName = "DOIS@CADERNOATLAS.LOCAL",
            Email = "dois@cadernoatlas.local",
            NormalizedEmail = "MESMO@CADERNOATLAS.LOCAL"
        });

        await Assert.ThrowsAsync<DbUpdateException>(
            () => dbContext.SaveChangesAsync());
    }

    private void DefinirVariaveis(
        string? email, string? senha, string? nome)
    {
        Environment.SetEnvironmentVariable(
            ProvisionamentoProprietario.VariavelEmail, email);
        Environment.SetEnvironmentVariable(
            ProvisionamentoProprietario.VariavelSenha, senha);
        Environment.SetEnvironmentVariable(
            ProvisionamentoProprietario.VariavelNome, nome);
    }

    private async Task<int> ContarUsuariosAsync()
    {
        using var scope = _services.CreateScope();
        return await scope.ServiceProvider
            .GetRequiredService<AppDbContext>()
            .Users.CountAsync();
    }

    public void Dispose()
    {
        DefinirVariaveis(_emailAnterior, _senhaAnterior, _nomeAnterior);
        _services.Dispose();
        _conexao.Dispose();
    }
}
