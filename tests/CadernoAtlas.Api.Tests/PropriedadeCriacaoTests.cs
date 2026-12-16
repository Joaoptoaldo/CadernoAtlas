using System.Net;
using System.Net.Http.Json;
using CadernoAtlas.Api.Contracts.PlanejamentoSemanal;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using CadernoAtlas.Api.Services.ConcursosExternos;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

// E1.3: cada caminho de criação atribui o proprietário a partir do
// usuário autenticado, conferido no banco.
public sealed class PropriedadeCriacaoTests
{
    [Fact]
    public async Task CriacoesViaApi_AtribuemUsuarioAutenticado()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();

        using var demanda = await client.PostAsJsonAsync(
            "/api/demandas-academicas",
            new { titulo = "Demanda dono", tipo = 0, importancia = 2 });
        Assert.Equal(HttpStatusCode.Created, demanda.StatusCode);

        using var sessao = await client.PostAsJsonAsync(
            "/api/sessoes-estudo",
            new
            {
                titulo = "Sessão dono",
                dataPlanejada = "2026-11-10",
                horaInicioPlanejada = "14:00:00",
                duracaoPlanejadaMinutos = 60
            });
        Assert.Equal(HttpStatusCode.Created, sessao.StatusCode);

        using var disponibilidade = await client.PostAsJsonAsync(
            "/api/disponibilidades-estudo",
            new
            {
                data = "2026-11-10",
                horaInicio = "09:00:00",
                horaFim = "11:00:00"
            });
        Assert.Equal(HttpStatusCode.Created, disponibilidade.StatusCode);

        using var caderno = await client.PostAsJsonAsync(
            "/api/cadernos",
            new { titulo = "Caderno dono" });
        Assert.Equal(HttpStatusCode.Created, caderno.StatusCode);

        using var concurso = await client.PostAsJsonAsync(
            "/api/concursos",
            new { nome = "Concurso dono", orgao = "Órgão dono" });
        Assert.Equal(HttpStatusCode.Created, concurso.StatusCode);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        Assert.Equal(
            factory.UsuarioIdTeste,
            (await db.DemandasAcademicas.SingleAsync()).UsuarioId);
        Assert.Equal(
            factory.UsuarioIdTeste,
            (await db.SessoesEstudo.SingleAsync()).UsuarioId);
        Assert.Equal(
            factory.UsuarioIdTeste,
            (await db.DisponibilidadesEstudo.SingleAsync()).UsuarioId);
        Assert.Equal(
            factory.UsuarioIdTeste,
            (await db.Cadernos.SingleAsync()).UsuarioId);
        Assert.Equal(
            factory.UsuarioIdTeste,
            (await db.Concursos.SingleAsync()).UsuarioId);
    }

    [Fact]
    public async Task Importacao_AtribuiMesmoDonoEDuplicadaRetorna409()
    {
        using var factory = new CustomWebApplicationFactory(
            concursoProvider: new FakeConcursoProvider());
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();

        var request = new
        {
            nome = "Concurso Importado Dono",
            orgao = "Órgão de Teste",
            banca = "FGV",
            numeroEdital = "001/2026"
        };

        using var primeira = await client.PostAsJsonAsync(
            "/api/concursos/descobertas/concurso-importar-teste/importar",
            request);
        Assert.Equal(HttpStatusCode.Created, primeira.StatusCode);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var concurso = await db.Concursos.SingleAsync();
        var origem = await db.ConcursosOrigensExternas.SingleAsync();
        Assert.Equal(factory.UsuarioIdTeste, concurso.UsuarioId);
        Assert.Equal(factory.UsuarioIdTeste, origem.UsuarioId);

        using var duplicada = await client.PostAsJsonAsync(
            "/api/concursos/descobertas/concurso-importar-teste/importar",
            request);
        Assert.Equal(HttpStatusCode.Conflict, duplicada.StatusCode);
    }

    [Fact]
    public async Task ConfirmarPlanejamento_SessoesComDono()
    {
        var agora = new DateTimeOffset(
            2026, 10, 19, 8, 0, 0, TimeSpan.FromHours(-3));
        using var factory = new CustomWebApplicationFactory(
            new FixedTimeProvider(agora));
        await factory.InicializarBancoAsync();

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider
                .GetRequiredService<AppDbContext>();
            db.DemandasAcademicas.Add(new DemandaAcademica
            {
                UsuarioId = factory.UsuarioIdTeste,
                Titulo = "Preparar confirmação",
                EsforcoEstimadoMinutos = 60,
                Importancia = ImportanciaDemandaAcademica.Media,
                Situacao = SituacaoDemandaAcademica.Pendente
            });
            db.DisponibilidadesEstudo.Add(new DisponibilidadeEstudo
            {
                UsuarioId = factory.UsuarioIdTeste,
                Data = new DateOnly(2026, 10, 19),
                HoraInicio = new TimeOnly(9, 0),
                HoraFim = new TimeOnly(12, 0)
            });
            await db.SaveChangesAsync();
        }

        using var client = factory.CreateClient();
        var previa = await client.GetFromJsonAsync<
            PlanejamentoSemanalResponse>(
            "/api/planejamento-semanal/previa?inicioSemana=2026-10-19");
        Assert.NotNull(previa);

        using var resposta = await client.PostAsJsonAsync(
            "/api/planejamento-semanal/confirmar",
            new ConfirmarPlanejamentoSemanalRequest(
                previa!.InicioSemana,
                previa.Agora,
                previa.PropostaId,
                previa.Alocacoes));
        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);

        using var consulta = factory.Services.CreateScope();
        var dbConsulta = consulta.ServiceProvider
            .GetRequiredService<AppDbContext>();
        var sessao = await dbConsulta.SessoesEstudo.SingleAsync();
        Assert.Equal(factory.UsuarioIdTeste, sessao.UsuarioId);
    }


    [Fact]
    public async Task Importacao_MesmaOrigemPorDoisUsuarios_AmbosImportam()
    {
        using var factory = new CustomWebApplicationFactory(
            concursoProvider: new FakeConcursoProvider());
        await factory.InicializarBancoAsync();
        var segundoId = await CriarSegundoUsuarioAsync(factory);
        using var clientA = factory.CreateClient();
        using var clientB = factory.CriarClienteAutenticado(
            SegundoEmail, SegundaSenha);

        var request = new
        {
            nome = "Concurso Importado Dois Donos",
            orgao = "Órgão de Teste",
            banca = "FGV",
            numeroEdital = "001/2026"
        };

        using var importacaoA = await clientA.PostAsJsonAsync(
            "/api/concursos/descobertas/concurso-importar-teste/importar",
            request);
        Assert.Equal(HttpStatusCode.Created, importacaoA.StatusCode);

        // A origem importada por A não bloqueia B: a unicidade é
        // por usuário, na validação antecipada e no índice.
        using var importacaoB = await clientB.PostAsJsonAsync(
            "/api/concursos/descobertas/concurso-importar-teste/importar",
            request);
        Assert.Equal(HttpStatusCode.Created, importacaoB.StatusCode);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var origens = await db.ConcursosOrigensExternas
            .OrderBy(origem => origem.UsuarioId)
            .ToListAsync();
        Assert.Equal(2, origens.Count);
        Assert.Contains(origens, o => o.UsuarioId == factory.UsuarioIdTeste);
        Assert.Contains(origens, o => o.UsuarioId == segundoId);
    }

    [Fact]
    public async Task Disponibilidade_SobrepostaEntreUsuarios_AmbosCadastram()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        await CriarSegundoUsuarioAsync(factory);
        using var clientA = factory.CreateClient();
        using var clientB = factory.CriarClienteAutenticado(
            SegundoEmail, SegundaSenha);

        var request = new
        {
            data = "2026-11-10",
            horaInicio = "09:00:00",
            horaFim = "11:00:00"
        };

        using var cadastroA = await clientA.PostAsJsonAsync(
            "/api/disponibilidades-estudo", request);
        Assert.Equal(HttpStatusCode.Created, cadastroA.StatusCode);

        // Mesmo intervalo, outro proprietário: não é sobreposição.
        using var cadastroB = await clientB.PostAsJsonAsync(
            "/api/disponibilidades-estudo", request);
        Assert.Equal(HttpStatusCode.Created, cadastroB.StatusCode);

        // Para o mesmo usuário, a sobreposição continua rejeitada.
        using var duplicadaA = await clientA.PostAsJsonAsync(
            "/api/disponibilidades-estudo", request);
        Assert.Equal(HttpStatusCode.Conflict, duplicadaA.StatusCode);
    }

    private const string SegundoEmail = "segundo@cadernoatlas.local";
    private const string SegundaSenha = "Senha-Segundo-123!";

    private static async Task<Guid> CriarSegundoUsuarioAsync(
        CustomWebApplicationFactory factory)
    {
        using var scope = factory.Services.CreateScope();
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();
        var resultado = await userManager.CreateAsync(
            new Usuario
            {
                UserName = SegundoEmail,
                Email = SegundoEmail,
                EmailConfirmed = true,
                Nome = "Segundo usuário de teste"
            },
            SegundaSenha);
        Assert.True(
            resultado.Succeeded,
            string.Join(
                "; ", resultado.Errors.Select(e => e.Description)));
        return (await userManager.FindByEmailAsync(SegundoEmail))!.Id;
    }

    private sealed class FixedTimeProvider(DateTimeOffset instant)
        : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => instant;
    }

    private sealed class FakeConcursoProvider : IConcursoProvider
    {
        public string CodigoFonte => "vagalix";

        public Task<CatalogoConcursosExternos> ObterConcursosAbertosAsync(
            CancellationToken cancellationToken)
        {
            var metadados = new MetadadosCatalogoConcursos(
                "Vagalix",
                new Uri("https://www.vagalix.com.br/dados/"),
                "CC BY 4.0",
                new Uri("https://creativecommons.org/licenses/by/4.0/"),
                "Fonte: Vagalix, dados abertos sob licença CC BY 4.0",
                new DateOnly(2026, 12, 10),
                new DateTimeOffset(2026, 12, 10, 12, 0, 0, TimeSpan.Zero),
                1);
            var descoberta = new ConcursoDescoberto(
                "concurso-importar-teste", "Órgão de Teste", "Federal",
                "RS", "Santa Maria", "FGV", 10, false, null, null, null,
                null, ["superior"], null, null, new DateOnly(2027, 1, 10),
                new Uri("https://www.vagalix.com.br/concursos/concurso-importar-teste"),
                new Uri("https://www.vagalix.com.br/editais/concurso-teste.pdf"),
                new DateOnly(2026, 12, 10));
            return Task.FromResult(
                new CatalogoConcursosExternos(metadados, [descoberta]));
        }
    }
}
