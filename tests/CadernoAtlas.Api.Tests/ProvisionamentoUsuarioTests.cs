using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using CadernoAtlas.Api.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

// Compartilha a coleção com os testes administrativos do
// proprietário: todos usam variáveis de ambiente do processo e não
// podem rodar em paralelo.
[Collection("VariaveisProprietario")]
public sealed class ProvisionamentoUsuarioTests : IDisposable
{
    private readonly SqliteConnection _conexao;
    private readonly ServiceProvider _services;
    private readonly string? _emailAnterior;
    private readonly string? _senhaAnterior;
    private readonly string? _nomeAnterior;

    public ProvisionamentoUsuarioTests()
    {
        _emailAnterior = Environment.GetEnvironmentVariable(
            ProvisionamentoUsuario.VariavelEmail);
        _senhaAnterior = Environment.GetEnvironmentVariable(
            ProvisionamentoUsuario.VariavelSenhaTemporaria);
        _nomeAnterior = Environment.GetEnvironmentVariable(
            ProvisionamentoUsuario.VariavelNome);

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

        var resultado = await ProvisionamentoUsuario
            .ExecutarAsync(_services);

        Assert.Equal(1, resultado);
        Assert.Equal(0, await ContarUsuariosAsync());
    }

    [Fact]
    public async Task Executar_CriaContaNaoConfirmadaComNome()
    {
        DefinirVariaveis(
            "convidada@cadernoatlas.local",
            "Temporaria!2026",
            "Convidada Teste");

        var resultado = await ProvisionamentoUsuario
            .ExecutarAsync(_services);

        Assert.Equal(0, resultado);

        using var scope = _services.CreateScope();
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();
        var usuario = await userManager.FindByEmailAsync(
            "convidada@cadernoatlas.local");

        Assert.NotNull(usuario);
        Assert.Equal("convidada@cadernoatlas.local", usuario.UserName);
        // Sem prova de posse do endereço, não fingir confirmação.
        Assert.False(usuario.EmailConfirmed);
        Assert.Equal("Convidada Teste", usuario.Nome);
        Assert.True(await userManager.CheckPasswordAsync(
            usuario, "Temporaria!2026"));
    }

    [Fact]
    public async Task Executar_SemNome_CriaComNomeNulo()
    {
        DefinirVariaveis(
            "convidada@cadernoatlas.local",
            "Temporaria!2026",
            nome: null);

        var resultado = await ProvisionamentoUsuario
            .ExecutarAsync(_services);

        Assert.Equal(0, resultado);

        using var scope = _services.CreateScope();
        var usuario = await scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>()
            .FindByEmailAsync("convidada@cadernoatlas.local");

        Assert.NotNull(usuario);
        Assert.Null(usuario.Nome);
    }

    [Fact]
    public async Task Executar_SegundaVez_NaoAlteraContaExistente()
    {
        DefinirVariaveis(
            "convidada@cadernoatlas.local",
            "Temporaria!2026",
            "Nome Original");
        var primeiro = await ProvisionamentoUsuario
            .ExecutarAsync(_services);

        // Segunda execução com outra senha e outro nome: idempotente,
        // nada muda.
        DefinirVariaveis(
            "convidada@cadernoatlas.local",
            "OutraSenha!2026",
            "Nome Trocado");
        var segundo = await ProvisionamentoUsuario
            .ExecutarAsync(_services);

        Assert.Equal(0, primeiro);
        Assert.Equal(0, segundo);
        Assert.Equal(1, await ContarUsuariosAsync());

        using var scope = _services.CreateScope();
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();
        var usuario = await userManager.FindByEmailAsync(
            "convidada@cadernoatlas.local");

        Assert.NotNull(usuario);
        Assert.Equal("Nome Original", usuario.Nome);
        Assert.True(await userManager.CheckPasswordAsync(
            usuario, "Temporaria!2026"));
        Assert.False(await userManager.CheckPasswordAsync(
            usuario, "OutraSenha!2026"));
    }

    [Fact]
    public async Task Executar_SenhaFraca_RetornaErroENaoCriaUsuario()
    {
        DefinirVariaveis(
            "convidada@cadernoatlas.local",
            "fraca",
            nome: null);

        var resultado = await ProvisionamentoUsuario
            .ExecutarAsync(_services);

        Assert.Equal(1, resultado);
        Assert.Equal(0, await ContarUsuariosAsync());
    }

    [Theory]
    [InlineData(false, false, false, false)]
    [InlineData(true, false, false, false)]
    [InlineData(false, true, false, false)]
    [InlineData(false, false, true, false)]
    [InlineData(true, true, false, true)]
    [InlineData(true, false, true, true)]
    [InlineData(false, true, true, true)]
    [InlineData(true, true, true, true)]
    public void ModosConflitam_MaisDeUmAtivo_Conflita(
        bool provisionarProprietario,
        bool trocarSenhaProprietario,
        bool provisionarUsuario,
        bool esperado)
    {
        Assert.Equal(
            esperado,
            ProvisionamentoUsuario.ModosConflitam(
                provisionarProprietario,
                trocarSenhaProprietario,
                provisionarUsuario));
    }

    private void DefinirVariaveis(
        string? email, string? senha, string? nome)
    {
        Environment.SetEnvironmentVariable(
            ProvisionamentoUsuario.VariavelEmail, email);
        Environment.SetEnvironmentVariable(
            ProvisionamentoUsuario.VariavelSenhaTemporaria, senha);
        Environment.SetEnvironmentVariable(
            ProvisionamentoUsuario.VariavelNome, nome);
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
