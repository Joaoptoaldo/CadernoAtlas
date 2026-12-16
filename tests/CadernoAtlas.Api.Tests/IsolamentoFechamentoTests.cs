using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CadernoAtlas.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

// E3.6: fechamento do isolamento. Só o que nenhum agregado
// prova sozinho: matriz anônima, cadastro inexistente,
// propriedade imutável por PUT, criação pelas claims e a
// regressão do AnyAsync predicado em Demandas.
public sealed class IsolamentoFechamentoTests
{
    [Fact]
    public async Task MatrizAnonima_401SemRedirecionamento()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var anonimo = factory.CriarClienteAnonimo();

        string[] rotas =
        [
            "/api/demandas-academicas",
            "/api/demandas-academicas/1/tarefas",
            "/api/sessoes-estudo",
            "/api/disponibilidades-estudo",
            "/api/planejamento-semanal/previa",
            "/api/cadernos",
            "/api/cadernos/1/secoes",
            "/api/cadernos/1/secoes/1/anotacoes",
            "/api/concursos",
            "/api/concursos/1/disciplinas",
            "/api/concursos/descobertas",
            "/api/auth/me"
        ];

        foreach (var rota in rotas)
        {
            using var resposta = await anonimo.GetAsync(rota);
            Assert.Equal(
                HttpStatusCode.Unauthorized, resposta.StatusCode);
            Assert.Null(resposta.Headers.Location);
        }
    }

    [Fact]
    public async Task Register_404AnonimoEAutenticado()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var anonimo = factory.CriarClienteAnonimo();
        using var autenticado = factory.CreateClient();

        var corpo = new
        {
            email = "novo@cadernoatlas.local",
            password = "Senha-123!"
        };

        using var semSessao = await anonimo.PostAsJsonAsync(
            "/register", corpo);
        Assert.Equal(HttpStatusCode.NotFound, semSessao.StatusCode);

        using var comSessao = await autenticado.PostAsJsonAsync(
            "/register", corpo);
        Assert.Equal(HttpStatusCode.NotFound, comSessao.StatusCode);
    }

    [Fact]
    public async Task PutRaizes_NaoTransfereProprietario()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();
        var donoB = factory.UsuarioIdSegundoTeste;

        var demandaId = await CriarAsync(clientA,
            "/api/demandas-academicas",
            new { titulo = "Demanda fechamento" });
        var cadernoId = await CriarAsync(clientA,
            "/api/cadernos",
            new { titulo = "Caderno fechamento" });
        var concursoId = await CriarAsync(clientA,
            "/api/concursos",
            new { nome = "Concurso fechamento", orgao = "Orgao" });
        var sessaoId = await CriarAsync(clientA,
            "/api/sessoes-estudo",
            new
            {
                titulo = "Sessao fechamento",
                dataPlanejada = "2027-01-04",
                horaInicioPlanejada = "09:00:00",
                duracaoPlanejadaMinutos = 60
            });

        // PUT com usuarioId de B no corpo: campo não existe no
        // contrato e deve ser ignorado, sem transferir o dono.
        (string Rota, object Corpo)[] puts =
        [
            ($"/api/demandas-academicas/{demandaId}",
                new { titulo = "Demanda editada", usuarioId = donoB }),
            ($"/api/cadernos/{cadernoId}",
                new { titulo = "Caderno editado", usuarioId = donoB }),
            ($"/api/concursos/{concursoId}",
                new
                {
                    nome = "Concurso editado",
                    orgao = "Orgao",
                    usuarioId = donoB
                }),
            ($"/api/sessoes-estudo/{sessaoId}",
                new
                {
                    titulo = "Sessao editada",
                    dataPlanejada = "2027-01-04",
                    horaInicioPlanejada = "09:00:00",
                    duracaoPlanejadaMinutos = 60,
                    usuarioId = donoB
                })
        ];

        foreach (var (rota, corpo) in puts)
        {
            using var put = await clientA.PutAsJsonAsync(rota, corpo);
            Assert.Equal(HttpStatusCode.OK, put.StatusCode);

            using var proprio = await clientA.GetAsync(rota);
            Assert.Equal(HttpStatusCode.OK, proprio.StatusCode);

            using var cruzado = await clientB.GetAsync(rota);
            Assert.Equal(HttpStatusCode.NotFound, cruzado.StatusCode);
        }

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider
            .GetRequiredService<AppDbContext>();
        Assert.Equal(factory.UsuarioIdTeste, await db.DemandasAcademicas
            .Where(d => d.Id == demandaId)
            .Select(d => d.UsuarioId).SingleAsync());
        Assert.Equal(factory.UsuarioIdTeste, await db.Cadernos
            .Where(c => c.Id == cadernoId)
            .Select(c => c.UsuarioId).SingleAsync());
        Assert.Equal(factory.UsuarioIdTeste, await db.Concursos
            .Where(c => c.Id == concursoId)
            .Select(c => c.UsuarioId).SingleAsync());
        Assert.Equal(factory.UsuarioIdTeste, await db.SessoesEstudo
            .Where(s => s.Id == sessaoId)
            .Select(s => s.UsuarioId).SingleAsync());
    }

    [Fact]
    public async Task Criacao_ProprietarioDasClaimsNuncaDoCorpo()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        await factory.CriarSegundoUsuarioAsync();
        var donoB = factory.UsuarioIdSegundoTeste;

        var demandaId = await CriarAsync(clientA,
            "/api/demandas-academicas",
            new { titulo = "Demanda claims", usuarioId = donoB });
        var cadernoId = await CriarAsync(clientA,
            "/api/cadernos",
            new { titulo = "Caderno claims", usuarioId = donoB });
        var concursoId = await CriarAsync(clientA,
            "/api/concursos",
            new
            {
                nome = "Concurso claims",
                orgao = "Orgao",
                usuarioId = donoB
            });
        var sessaoId = await CriarAsync(clientA,
            "/api/sessoes-estudo",
            new
            {
                titulo = "Sessao claims",
                dataPlanejada = "2027-01-05",
                horaInicioPlanejada = "09:00:00",
                duracaoPlanejadaMinutos = 60,
                usuarioId = donoB
            });
        var disponibilidadeId = await CriarAsync(clientA,
            "/api/disponibilidades-estudo",
            new
            {
                data = "2027-01-05",
                horaInicio = "08:00:00",
                horaFim = "10:00:00",
                usuarioId = donoB
            });

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider
            .GetRequiredService<AppDbContext>();
        Assert.Equal(factory.UsuarioIdTeste, await db.DemandasAcademicas
            .Where(d => d.Id == demandaId)
            .Select(d => d.UsuarioId).SingleAsync());
        Assert.Equal(factory.UsuarioIdTeste, await db.Cadernos
            .Where(c => c.Id == cadernoId)
            .Select(c => c.UsuarioId).SingleAsync());
        Assert.Equal(factory.UsuarioIdTeste, await db.Concursos
            .Where(c => c.Id == concursoId)
            .Select(c => c.UsuarioId).SingleAsync());
        Assert.Equal(factory.UsuarioIdTeste, await db.SessoesEstudo
            .Where(s => s.Id == sessaoId)
            .Select(s => s.UsuarioId).SingleAsync());
        Assert.Equal(factory.UsuarioIdTeste,
            await db.DisponibilidadesEstudo
                .Where(d => d.Id == disponibilidadeId)
                .Select(d => d.UsuarioId).SingleAsync());
    }

    [Fact]
    public async Task ConcluirDemanda_TarefaPendente_400Dono_404Outro()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var demandaId = await CriarAsync(clientA,
            "/api/demandas-academicas",
            new { titulo = "Demanda concluir fechamento" });
        await CriarAsync(clientA,
            $"/api/demandas-academicas/{demandaId}/tarefas",
            new { titulo = "Tarefa pendente fechamento" });

        // Situacao 2 = Concluida.
        var corpo = new
        {
            titulo = "Demanda concluir fechamento",
            situacao = 2
        };

        using var dono = await clientA.PutAsJsonAsync(
            $"/api/demandas-academicas/{demandaId}", corpo);
        Assert.Equal(HttpStatusCode.BadRequest, dono.StatusCode);

        using var cruzado = await clientB.PutAsJsonAsync(
            $"/api/demandas-academicas/{demandaId}", corpo);
        Assert.Equal(HttpStatusCode.NotFound, cruzado.StatusCode);
    }

    private static async Task<int> CriarAsync(
        HttpClient client, string rota, object corpo)
    {
        using var resposta = await client.PostAsJsonAsync(rota, corpo);
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        using var json = JsonDocument.Parse(
            await resposta.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("id").GetInt32();
    }
}
