using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CadernoAtlas.Api.Contracts.Concursos;
using CadernoAtlas.Api.Contracts.DisciplinasEdital;
using CadernoAtlas.Api.Contracts.TopicosEdital;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

// E3.5: isolamento de concursos, disciplinas e tópicos. A é
// o dono, B é o terceiro autenticado; registro de outro dono
// responde 404 indistinguível de inexistente nos três níveis,
// combinações de IDs cruzados não acessam nem escrevem, pai
// de outro dono cai no mesmo 400 genérico e nenhum efeito
// colateral atinge a subárvore de A.
public sealed class IsolamentoConcursosTests
{
    private const int IdInexistente = 999999;

    [Fact]
    public async Task ListarConcursos_SoProprios_SemVazarOrigem()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var concursoA = await CriarConcursoAsync(
            clientA, "Concurso de A listagem");
        await SemearOrigemAsync(factory, concursoA.Id);
        var concursoB = await CriarConcursoAsync(
            clientB, "Concurso de B listagem");

        var listaB = await clientB.GetFromJsonAsync<
            List<ConcursoResponse>>("/api/concursos");
        Assert.NotNull(listaB);
        Assert.Contains(listaB!, c => c.Id == concursoB.Id);
        Assert.DoesNotContain(listaB!, c => c.Id == concursoA.Id);
        // A projeção de origens de A não vaza para B.
        Assert.DoesNotContain(
            listaB!,
            c => c.OrigensExternas.Any(
                o => o.IdentificadorExterno == "origem-de-a"));

        var listaA = await clientA.GetFromJsonAsync<
            List<ConcursoResponse>>("/api/concursos");
        Assert.NotNull(listaA);
        var proprioA = Assert.Single(
            listaA!, c => c.Id == concursoA.Id);
        Assert.Contains(
            proprioA.OrigensExternas,
            o => o.IdentificadorExterno == "origem-de-a");
    }

    [Fact]
    public async Task ObterConcursoDeOutro_404IgualInexistente()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var concursoA = await CriarConcursoAsync(
            clientA, "Concurso de A obter");

        using var cruzado = await clientB.GetAsync(
            $"/api/concursos/{concursoA.Id}");
        using var inexistente = await clientB.GetAsync(
            $"/api/concursos/{IdInexistente}");
        Assert.Equal(HttpStatusCode.NotFound, cruzado.StatusCode);
        await AssertCorpos404IguaisAsync(inexistente, cruzado);

        using var proprio = await clientA.GetAsync(
            $"/api/concursos/{concursoA.Id}");
        Assert.Equal(HttpStatusCode.OK, proprio.StatusCode);
    }

    [Fact]
    public async Task AtualizarExcluirConcursoDeOutro_404ESubArvoreIntacta()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var (concursoA, disciplinaA, topicoA, subtopicoA) =
            await CriarCadeiaAsync(clientA, "subarvore");

        using var atualizar = await clientB.PutAsJsonAsync(
            $"/api/concursos/{concursoA.Id}",
            new AtualizarConcursoRequest
            {
                Nome = "Concurso alterado por B",
                Orgao = "Orgao de B"
            });
        Assert.Equal(HttpStatusCode.NotFound, atualizar.StatusCode);

        using var excluir = await clientB.DeleteAsync(
            $"/api/concursos/{concursoA.Id}");
        Assert.Equal(HttpStatusCode.NotFound, excluir.StatusCode);

        var concurso = await clientA.GetFromJsonAsync<
            ConcursoResponse>($"/api/concursos/{concursoA.Id}");
        Assert.Equal(concursoA.Nome, concurso!.Nome);
        var disciplina = await clientA.GetFromJsonAsync<
            DisciplinaEditalResponse>(
            UrlDisciplina(concursoA.Id, disciplinaA.Id));
        Assert.Equal(disciplinaA.Nome, disciplina!.Nome);
        var topico = await clientA.GetFromJsonAsync<
            TopicoEditalResponse>(
            UrlTopico(concursoA.Id, disciplinaA.Id, topicoA.Id));
        Assert.Equal(topicoA.Descricao, topico!.Descricao);
        var subtopico = await clientA.GetFromJsonAsync<
            TopicoEditalResponse>(
            UrlTopico(concursoA.Id, disciplinaA.Id, subtopicoA.Id));
        Assert.Equal(topicoA.Id, subtopico!.TopicoPaiId);
    }

    [Fact]
    public async Task ListarCriarDisciplinaEmConcursoDeOutro_404()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var concursoA = await CriarConcursoAsync(
            clientA, "Concurso de A disciplinas");
        await CriarDisciplinaAsync(
            clientA, concursoA.Id, "Disciplina de A");

        using var listar = await clientB.GetAsync(
            $"/api/concursos/{concursoA.Id}/disciplinas");
        using var inexistente = await clientB.GetAsync(
            $"/api/concursos/{IdInexistente}/disciplinas");
        Assert.Equal(HttpStatusCode.NotFound, listar.StatusCode);
        await AssertCorpos404IguaisAsync(inexistente, listar);

        using var criar = await clientB.PostAsJsonAsync(
            $"/api/concursos/{concursoA.Id}/disciplinas",
            new CriarDisciplinaEditalRequest
            {
                Nome = "Disciplina intrusa de B",
                Ordem = 99
            });
        Assert.Equal(HttpStatusCode.NotFound, criar.StatusCode);

        var disciplinasA = await clientA.GetFromJsonAsync<
            List<DisciplinaEditalResponse>>(
            $"/api/concursos/{concursoA.Id}/disciplinas");
        Assert.NotNull(disciplinasA);
        Assert.Single(disciplinasA!);
        Assert.Equal("Disciplina de A", disciplinasA![0].Nome);
    }

    [Fact]
    public async Task ObterAtualizarExcluirDisciplinaDeOutro_404EIntacta()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var (concursoA, disciplinaA, _, _) =
            await CriarCadeiaAsync(clientA, "disciplina");
        var url = UrlDisciplina(concursoA.Id, disciplinaA.Id);

        using var obter = await clientB.GetAsync(url);
        using var inexistente = await clientB.GetAsync(
            UrlDisciplina(concursoA.Id, IdInexistente));
        Assert.Equal(HttpStatusCode.NotFound, obter.StatusCode);
        await AssertCorpos404IguaisAsync(inexistente, obter);

        using var atualizar = await clientB.PutAsJsonAsync(
            url,
            new AtualizarDisciplinaEditalRequest
            {
                Nome = "Disciplina alterada por B",
                Ordem = 99
            });
        Assert.Equal(HttpStatusCode.NotFound, atualizar.StatusCode);

        using var excluir = await clientB.DeleteAsync(url);
        Assert.Equal(HttpStatusCode.NotFound, excluir.StatusCode);

        var disciplina = await clientA.GetFromJsonAsync<
            DisciplinaEditalResponse>(url);
        Assert.Equal(disciplinaA.Nome, disciplina!.Nome);
        Assert.Equal(disciplinaA.Ordem, disciplina.Ordem);
    }

    [Fact]
    public async Task ListarCriarTopicoEmCadeiaDeOutro_404()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var (concursoA, disciplinaA, topicoA, _) =
            await CriarCadeiaAsync(clientA, "topicos");
        var urlLista =
            $"/api/concursos/{concursoA.Id}" +
            $"/disciplinas/{disciplinaA.Id}/topicos";

        using var listar = await clientB.GetAsync(urlLista);
        Assert.Equal(HttpStatusCode.NotFound, listar.StatusCode);

        using var criar = await clientB.PostAsJsonAsync(
            urlLista,
            new CriarTopicoEditalRequest
            {
                Descricao = "Topico intruso de B",
                Ordem = 99
            });
        Assert.Equal(HttpStatusCode.NotFound, criar.StatusCode);

        var topicosA = await clientA.GetFromJsonAsync<
            List<TopicoEditalResponse>>(urlLista);
        Assert.NotNull(topicosA);
        Assert.Equal(2, topicosA!.Count);
        Assert.Contains(topicosA, t => t.Id == topicoA.Id);
    }

    [Fact]
    public async Task ObterTopicoDeOutro_404IgualInexistente()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var (concursoA, disciplinaA, topicoA, _) =
            await CriarCadeiaAsync(clientA, "obter-topico");
        var url = UrlTopico(
            concursoA.Id, disciplinaA.Id, topicoA.Id);

        using var cruzado = await clientB.GetAsync(url);
        using var inexistente = await clientB.GetAsync(
            UrlTopico(concursoA.Id, disciplinaA.Id, IdInexistente));
        Assert.Equal(HttpStatusCode.NotFound, cruzado.StatusCode);
        await AssertCorpos404IguaisAsync(inexistente, cruzado);
        var corpo = await cruzado.Content.ReadAsStringAsync();
        Assert.DoesNotContain(topicoA.Descricao, corpo);

        using var proprio = await clientA.GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, proprio.StatusCode);
    }

    [Fact]
    public async Task AtualizarExcluirTopicoDeOutro_404EIntacto()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var (concursoA, disciplinaA, topicoA, subtopicoA) =
            await CriarCadeiaAsync(clientA, "topico");
        var url = UrlTopico(
            concursoA.Id, disciplinaA.Id, topicoA.Id);

        using var atualizar = await clientB.PutAsJsonAsync(
            url,
            new AtualizarTopicoEditalRequest
            {
                Descricao = "Topico alterado por B",
                Ordem = 99
            });
        Assert.Equal(HttpStatusCode.NotFound, atualizar.StatusCode);

        using var excluir = await clientB.DeleteAsync(url);
        Assert.Equal(HttpStatusCode.NotFound, excluir.StatusCode);

        var topico = await clientA.GetFromJsonAsync<
            TopicoEditalResponse>(url);
        Assert.Equal(topicoA.Descricao, topico!.Descricao);
        var subtopico = await clientA.GetFromJsonAsync<
            TopicoEditalResponse>(
            UrlTopico(concursoA.Id, disciplinaA.Id, subtopicoA.Id));
        Assert.Equal(topicoA.Id, subtopico!.TopicoPaiId);
    }

    [Fact]
    public async Task CombinacoesDeIdsPropriosComDeOutro_404()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var (concursoA, disciplinaA, topicoA, _) =
            await CriarCadeiaAsync(clientA, "combinacao-a");
        var (concursoB, disciplinaB, topicoB, _) =
            await CriarCadeiaAsync(clientB, "combinacao-b");

        // Leituras com cadeia mista, nos dois sentidos.
        foreach (var url in new[]
        {
            UrlDisciplina(concursoB.Id, disciplinaA.Id),
            UrlDisciplina(concursoA.Id, disciplinaB.Id),
            UrlTopico(concursoB.Id, disciplinaB.Id, topicoA.Id),
            UrlTopico(concursoB.Id, disciplinaA.Id, topicoA.Id),
            UrlTopico(concursoA.Id, disciplinaB.Id, topicoB.Id)
        })
        {
            using var resposta = await clientB.GetAsync(url);
            Assert.Equal(
                HttpStatusCode.NotFound, resposta.StatusCode);
        }

        // Escritas com cadeia mista também são 404.
        using var putDisciplina = await clientB.PutAsJsonAsync(
            UrlDisciplina(concursoB.Id, disciplinaA.Id),
            new AtualizarDisciplinaEditalRequest
            {
                Nome = "Disciplina alterada por B",
                Ordem = 99
            });
        Assert.Equal(
            HttpStatusCode.NotFound, putDisciplina.StatusCode);

        using var deleteDisciplina = await clientB.DeleteAsync(
            UrlDisciplina(concursoB.Id, disciplinaA.Id));
        Assert.Equal(
            HttpStatusCode.NotFound, deleteDisciplina.StatusCode);

        using var putTopico = await clientB.PutAsJsonAsync(
            UrlTopico(concursoB.Id, disciplinaB.Id, topicoA.Id),
            new AtualizarTopicoEditalRequest
            {
                Descricao = "Topico alterado por B",
                Ordem = 99
            });
        Assert.Equal(HttpStatusCode.NotFound, putTopico.StatusCode);

        using var deleteTopico = await clientB.DeleteAsync(
            UrlTopico(concursoB.Id, disciplinaA.Id, topicoA.Id));
        Assert.Equal(
            HttpStatusCode.NotFound, deleteTopico.StatusCode);

        var urlListaMista =
            $"/api/concursos/{concursoB.Id}" +
            $"/disciplinas/{disciplinaA.Id}/topicos";
        using var listarMista = await clientB.GetAsync(urlListaMista);
        Assert.Equal(
            HttpStatusCode.NotFound, listarMista.StatusCode);

        using var criarMista = await clientB.PostAsJsonAsync(
            urlListaMista,
            new CriarTopicoEditalRequest
            {
                Descricao = "Topico intruso de B",
                Ordem = 99
            });
        Assert.Equal(
            HttpStatusCode.NotFound, criarMista.StatusCode);

        // Registros de A e de B intactos após as tentativas.
        var disciplina = await clientA.GetFromJsonAsync<
            DisciplinaEditalResponse>(
            UrlDisciplina(concursoA.Id, disciplinaA.Id));
        Assert.Equal(disciplinaA.Nome, disciplina!.Nome);
        var topico = await clientA.GetFromJsonAsync<
            TopicoEditalResponse>(
            UrlTopico(concursoA.Id, disciplinaA.Id, topicoA.Id));
        Assert.Equal(topicoA.Descricao, topico!.Descricao);
        var topicoProprioB = await clientB.GetFromJsonAsync<
            TopicoEditalResponse>(
            UrlTopico(concursoB.Id, disciplinaB.Id, topicoB.Id));
        Assert.Equal(topicoB.Descricao, topicoProprioB!.Descricao);
    }

    [Fact]
    public async Task PaiDeOutroDono_400IdenticoAoInexistente()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var (_, _, topicoA, _) =
            await CriarCadeiaAsync(clientA, "pai-a");
        var (concursoB, disciplinaB, topicoB, _) =
            await CriarCadeiaAsync(clientB, "pai-b");
        var urlLista =
            $"/api/concursos/{concursoB.Id}" +
            $"/disciplinas/{disciplinaB.Id}/topicos";

        // Criar tópico próprio com pai de A: mesmo 400 e
        // mesma mensagem de pai inexistente.
        using var paiDeOutro = await clientB.PostAsJsonAsync(
            urlLista,
            new CriarTopicoEditalRequest
            {
                Descricao = "Filho de pai alheio",
                Ordem = 5,
                TopicoPaiId = topicoA.Id
            });
        using var paiInexistente = await clientB.PostAsJsonAsync(
            urlLista,
            new CriarTopicoEditalRequest
            {
                Descricao = "Filho de pai inexistente",
                Ordem = 5,
                TopicoPaiId = IdInexistente
            });
        Assert.Equal(
            HttpStatusCode.BadRequest, paiDeOutro.StatusCode);
        Assert.Equal(
            HttpStatusCode.BadRequest, paiInexistente.StatusCode);
        Assert.Equal(
            await paiInexistente.Content.ReadAsStringAsync(),
            await paiDeOutro.Content.ReadAsStringAsync());

        // Atualizar tópico próprio apontando para pai de A:
        // idem, sem alterar o tópico.
        using var atualizar = await clientB.PutAsJsonAsync(
            UrlTopico(concursoB.Id, disciplinaB.Id, topicoB.Id),
            new AtualizarTopicoEditalRequest
            {
                Descricao = topicoB.Descricao,
                Ordem = topicoB.Ordem,
                TopicoPaiId = topicoA.Id
            });
        Assert.Equal(
            HttpStatusCode.BadRequest, atualizar.StatusCode);
        Assert.Equal(
            await paiInexistente.Content.ReadAsStringAsync(),
            await atualizar.Content.ReadAsStringAsync());

        var topico = await clientB.GetFromJsonAsync<
            TopicoEditalResponse>(
            UrlTopico(concursoB.Id, disciplinaB.Id, topicoB.Id));
        Assert.Null(topico!.TopicoPaiId);
    }

    [Fact]
    public async Task MesmoNomeEntreUsuarios_SemConflito()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        // Regressão: sem unicidade de nome em nenhum nível.
        var concursoA = await CriarConcursoAsync(
            clientA, "Concurso compartilhado");
        var concursoB = await CriarConcursoAsync(
            clientB, "Concurso compartilhado");
        Assert.NotEqual(concursoA.Id, concursoB.Id);

        var disciplinaA = await CriarDisciplinaAsync(
            clientA, concursoA.Id, "Disciplina compartilhada");
        var disciplinaB = await CriarDisciplinaAsync(
            clientB, concursoB.Id, "Disciplina compartilhada");
        Assert.NotEqual(disciplinaA.Id, disciplinaB.Id);

        var topicoA = await CriarTopicoAsync(
            clientA, concursoA.Id, disciplinaA.Id,
            "Topico compartilhado", null);
        var topicoB = await CriarTopicoAsync(
            clientB, concursoB.Id, disciplinaB.Id,
            "Topico compartilhado", null);
        Assert.NotEqual(topicoA.Id, topicoB.Id);
    }

    private static string UrlDisciplina(
        int concursoId, int disciplinaId) =>
        $"/api/concursos/{concursoId}/disciplinas/{disciplinaId}";

    private static string UrlTopico(
        int concursoId, int disciplinaId, int topicoId) =>
        $"/api/concursos/{concursoId}" +
        $"/disciplinas/{disciplinaId}/topicos/{topicoId}";

    // Mesmo código e mesmo corpo, exceto o traceId que o
    // ASP.NET Core gera por requisição.
    private static async Task AssertCorpos404IguaisAsync(
        HttpResponseMessage inexistente,
        HttpResponseMessage cruzado)
    {
        static async Task<string> NormalizarAsync(
            HttpResponseMessage resposta)
        {
            var corpo = await resposta.Content.ReadAsStringAsync();
            using var documento = JsonDocument.Parse(corpo);
            var campos = documento.RootElement
                .EnumerateObject()
                .Where(campo => campo.Name != "traceId")
                .Select(campo => $"{campo.Name}={campo.Value}");
            return string.Join(";", campos);
        }

        Assert.Equal(
            await NormalizarAsync(inexistente),
            await NormalizarAsync(cruzado));
    }

    private static async Task SemearOrigemAsync(
        CustomWebApplicationFactory factory, int concursoId)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider
            .GetRequiredService<AppDbContext>();
        db.ConcursosOrigensExternas.Add(new ConcursoOrigemExterna
        {
            UsuarioId = factory.UsuarioIdTeste,
            ConcursoId = concursoId,
            CodigoFonte = "teste",
            IdentificadorExterno = "origem-de-a",
            NomeFonte = "Fonte de teste",
            UrlOrigem = "https://exemplo.invalid/origem-de-a",
            Licenca = "Teste",
            Atribuicao = "Teste"
        });
        await db.SaveChangesAsync();
    }

    private static async Task<(
        ConcursoResponse Concurso,
        DisciplinaEditalResponse Disciplina,
        TopicoEditalResponse Topico,
        TopicoEditalResponse Subtopico)> CriarCadeiaAsync(
        HttpClient client, string sufixo)
    {
        var concurso = await CriarConcursoAsync(
            client, $"Concurso {sufixo}");
        var disciplina = await CriarDisciplinaAsync(
            client, concurso.Id, $"Disciplina {sufixo}");
        var topico = await CriarTopicoAsync(
            client, concurso.Id, disciplina.Id,
            $"Topico {sufixo}", null);
        var subtopico = await CriarTopicoAsync(
            client, concurso.Id, disciplina.Id,
            $"Subtopico {sufixo}", topico.Id);
        return (concurso, disciplina, topico, subtopico);
    }

    private static async Task<ConcursoResponse> CriarConcursoAsync(
        HttpClient client, string nome)
    {
        using var resposta = await client.PostAsJsonAsync(
            "/api/concursos",
            new CriarConcursoRequest
            {
                Nome = nome,
                Orgao = "Orgao de teste"
            });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var concurso = await resposta.Content
            .ReadFromJsonAsync<ConcursoResponse>();
        Assert.NotNull(concurso);
        return concurso!;
    }

    private static async Task<DisciplinaEditalResponse>
        CriarDisciplinaAsync(
            HttpClient client, int concursoId, string nome)
    {
        using var resposta = await client.PostAsJsonAsync(
            $"/api/concursos/{concursoId}/disciplinas",
            new CriarDisciplinaEditalRequest
            {
                Nome = nome,
                Ordem = 1
            });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var disciplina = await resposta.Content
            .ReadFromJsonAsync<DisciplinaEditalResponse>();
        Assert.NotNull(disciplina);
        return disciplina!;
    }

    private static async Task<TopicoEditalResponse> CriarTopicoAsync(
        HttpClient client,
        int concursoId,
        int disciplinaId,
        string descricao,
        int? topicoPaiId)
    {
        using var resposta = await client.PostAsJsonAsync(
            $"/api/concursos/{concursoId}" +
            $"/disciplinas/{disciplinaId}/topicos",
            new CriarTopicoEditalRequest
            {
                Descricao = descricao,
                Ordem = 1,
                TopicoPaiId = topicoPaiId
            });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var topico = await resposta.Content
            .ReadFromJsonAsync<TopicoEditalResponse>();
        Assert.NotNull(topico);
        return topico!;
    }
}
