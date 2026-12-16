using System.Net;
using System.Net.Http.Json;
using CadernoAtlas.Api.Contracts.SessoesEstudo;
using CadernoAtlas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace CadernoAtlas.Api.Tests;

// E3.2 no banco real: a constraint de sobreposição por usuário
// via HTTP e as transições cruzadas sem tocar o estado de A.
// Banco compartilhado e persistente: títulos únicos, datas
// aleatórias distantes, asserções por id e limpeza.
[Collection(PostgreSqlSessoesEstudoCollection.Nome)]
[Trait("Category", "PostgreSql")]
public sealed class PostgreSqlIsolamentoSessoesEstudoTests(
    PostgreSqlSessoesEstudoFixture fixture)
    : IAsyncLifetime
{
    private readonly HashSet<int> _sessoesCriadas = [];

    private static string TituloUnico(string prefixo) =>
        $"{prefixo} {Guid.NewGuid():N}";

    private static DateOnly DataAleatoria() =>
        new DateOnly(2035, 1, 1).AddDays(Random.Shared.Next(0, 3000));

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync()
    {
        if (_sessoesCriadas.Count == 0)
        {
            return;
        }

        await using var db = fixture.CreateDbContext();
        var sessoes = await db.SessoesEstudo
            .Where(s => _sessoesCriadas.Contains(s.Id))
            .ToListAsync();
        if (sessoes.Count > 0)
        {
            db.SessoesEstudo.RemoveRange(sessoes);
            await db.SaveChangesAsync();
        }
    }

    [Fact]
    public async Task Sobreposicao_EntreUsuariosPermite_PropriaRejeita()
    {
        using var factory = new PostgreSqlWebApplicationFactory(
            fixture.ConnectionString);
        using var clientA = factory.CreateClient();
        using var clientB = factory.CriarClienteSegundoUsuario();
        var data = DataAleatoria();

        var sessaoA = await CriarSessaoAsync(
            clientA, TituloUnico("Sessão A sobreposicao E3.2 PG"), data);

        // Mesmo intervalo, outro proprietário: a constraint é por
        // usuário, então B cria normalmente.
        var sessaoB = await CriarSessaoAsync(
            clientB, TituloUnico("Sessão B sobreposicao E3.2 PG"), data);
        Assert.NotEqual(sessaoA.Id, sessaoB.Id);

        // Sobrepor a própria sessão ativa continua 409.
        using var duplicada = await clientB.PostAsJsonAsync(
            "/api/sessoes-estudo",
            Request(TituloUnico("Sessão B duplicada E3.2 PG"), data));
        Assert.Equal(HttpStatusCode.Conflict, duplicada.StatusCode);
    }

    [Fact]
    public async Task TransicoesCruzadas_404_EstadoIntacto()
    {
        using var factory = new PostgreSqlWebApplicationFactory(
            fixture.ConnectionString);
        using var clientA = factory.CreateClient();
        using var clientB = factory.CriarClienteSegundoUsuario();
        var data = DataAleatoria();

        var sessaoA = await CriarSessaoAsync(
            clientA, TituloUnico("Sessão A transicoes E3.2 PG"), data);

        foreach (var acao in new[] { "iniciar", "concluir", "cancelar" })
        {
            using var resposta = await clientB.PostAsync(
                $"/api/sessoes-estudo/{sessaoA.Id}/{acao}", null);
            Assert.Equal(HttpStatusCode.NotFound, resposta.StatusCode);
        }

        using var excluir = await clientB.DeleteAsync(
            $"/api/sessoes-estudo/{sessaoA.Id}");
        Assert.Equal(HttpStatusCode.NotFound, excluir.StatusCode);

        await using var db = fixture.CreateDbContext();
        var relida = await db.SessoesEstudo
            .AsNoTracking()
            .SingleAsync(s => s.Id == sessaoA.Id);
        Assert.Equal(SituacaoSessaoEstudo.Planejada, relida.Situacao);
        Assert.Equal(data, relida.DataPlanejada);
        Assert.Null(relida.InicioRealEm);
    }

    private static CriarSessaoEstudoRequest Request(
        string titulo, DateOnly data) => new()
    {
        Titulo = titulo,
        DataPlanejada = data,
        HoraInicioPlanejada = new TimeOnly(14, 0),
        DuracaoPlanejadaMinutos = 60
    };

    private async Task<SessaoEstudoResponse> CriarSessaoAsync(
        HttpClient client, string titulo, DateOnly data)
    {
        using var resposta = await client.PostAsJsonAsync(
            "/api/sessoes-estudo", Request(titulo, data));
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var sessao = (await resposta.Content
            .ReadFromJsonAsync<SessaoEstudoResponse>())!;
        _sessoesCriadas.Add(sessao.Id);
        return sessao;
    }
}
