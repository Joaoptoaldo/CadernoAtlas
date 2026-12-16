using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CadernoAtlas.Api.Contracts.AnotacoesCaderno;
using CadernoAtlas.Api.Contracts.Cadernos;
using CadernoAtlas.Api.Contracts.SecoesCaderno;

namespace CadernoAtlas.Api.Tests;

// E3.4: isolamento de cadernos, seções e anotações. A é o
// dono, B é o terceiro autenticado; registro de outro dono
// responde 404 indistinguível de inexistente nos três níveis,
// combinações de IDs cruzados não acessam nem escrevem e
// nenhum efeito colateral atinge a subárvore de A.
public sealed class IsolamentoCadernosTests
{
    private const int IdInexistente = 999999;

    [Fact]
    public async Task ListarCadernos_SoRetornaProprios()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var cadernoA = await CriarCadernoAsync(
            clientA, "Caderno de A listagem");
        var cadernoB = await CriarCadernoAsync(
            clientB, "Caderno de B listagem");

        var listaB = await clientB.GetFromJsonAsync<
            List<CadernoResponse>>("/api/cadernos");
        Assert.NotNull(listaB);
        Assert.Contains(listaB!, c => c.Id == cadernoB.Id);
        Assert.DoesNotContain(listaB!, c => c.Id == cadernoA.Id);

        var listaA = await clientA.GetFromJsonAsync<
            List<CadernoResponse>>("/api/cadernos");
        Assert.NotNull(listaA);
        Assert.Contains(listaA!, c => c.Id == cadernoA.Id);
        Assert.DoesNotContain(listaA!, c => c.Id == cadernoB.Id);
    }

    [Fact]
    public async Task ObterCadernoDeOutro_404IgualInexistente()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var cadernoA = await CriarCadernoAsync(
            clientA, "Caderno de A obter");

        using var cruzado = await clientB.GetAsync(
            $"/api/cadernos/{cadernoA.Id}");
        using var inexistente = await clientB.GetAsync(
            $"/api/cadernos/{IdInexistente}");
        Assert.Equal(HttpStatusCode.NotFound, cruzado.StatusCode);
        Assert.Equal(
            HttpStatusCode.NotFound, inexistente.StatusCode);
        await AssertCorpos404IguaisAsync(inexistente, cruzado);

        using var proprio = await clientA.GetAsync(
            $"/api/cadernos/{cadernoA.Id}");
        Assert.Equal(HttpStatusCode.OK, proprio.StatusCode);
    }

    [Fact]
    public async Task AtualizarExcluirCadernoDeOutro_404ESubArvoreIntacta()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var (cadernoA, secaoA, anotacaoA) =
            await CriarCadeiaAsync(clientA, "subarvore");

        using var atualizar = await clientB.PutAsJsonAsync(
            $"/api/cadernos/{cadernoA.Id}",
            new AtualizarCadernoRequest
            {
                Titulo = "Titulo alterado por B"
            });
        Assert.Equal(HttpStatusCode.NotFound, atualizar.StatusCode);

        using var excluir = await clientB.DeleteAsync(
            $"/api/cadernos/{cadernoA.Id}");
        Assert.Equal(HttpStatusCode.NotFound, excluir.StatusCode);

        // Subárvore inteira intacta para o dono.
        var caderno = await clientA.GetFromJsonAsync<CadernoResponse>(
            $"/api/cadernos/{cadernoA.Id}");
        Assert.Equal(cadernoA.Titulo, caderno!.Titulo);
        var secao = await clientA.GetFromJsonAsync<
            SecaoCadernoResponse>(
            $"/api/cadernos/{cadernoA.Id}/secoes/{secaoA.Id}");
        Assert.Equal(secaoA.Titulo, secao!.Titulo);
        Assert.Equal(1, secao.QuantidadeAnotacoes);
        var anotacao = await clientA.GetFromJsonAsync<
            AnotacaoCadernoResponse>(
            UrlAnotacao(cadernoA.Id, secaoA.Id, anotacaoA.Id));
        Assert.Equal(anotacaoA.Titulo, anotacao!.Titulo);
        Assert.Equal(
            anotacaoA.ConteudoMarkdown, anotacao.ConteudoMarkdown);
    }

    [Fact]
    public async Task ListarCriarSecaoEmCadernoDeOutro_404()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var cadernoA = await CriarCadernoAsync(
            clientA, "Caderno de A secoes");
        await CriarSecaoAsync(clientA, cadernoA.Id, "Secao de A");

        using var listar = await clientB.GetAsync(
            $"/api/cadernos/{cadernoA.Id}/secoes");
        using var inexistente = await clientB.GetAsync(
            $"/api/cadernos/{IdInexistente}/secoes");
        Assert.Equal(HttpStatusCode.NotFound, listar.StatusCode);
        await AssertCorpos404IguaisAsync(inexistente, listar);

        using var criar = await clientB.PostAsJsonAsync(
            $"/api/cadernos/{cadernoA.Id}/secoes",
            new CriarSecaoCadernoRequest
            {
                Titulo = "Secao intrusa de B"
            });
        Assert.Equal(HttpStatusCode.NotFound, criar.StatusCode);

        var secoesA = await clientA.GetFromJsonAsync<
            List<SecaoCadernoResponse>>(
            $"/api/cadernos/{cadernoA.Id}/secoes");
        Assert.NotNull(secoesA);
        Assert.Single(secoesA!);
        Assert.Equal("Secao de A", secoesA![0].Titulo);
    }

    [Fact]
    public async Task ObterAtualizarExcluirSecaoDeOutro_404EIntacta()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var (cadernoA, secaoA, _) =
            await CriarCadeiaAsync(clientA, "secao");
        var url = $"/api/cadernos/{cadernoA.Id}/secoes/{secaoA.Id}";

        using var obter = await clientB.GetAsync(url);
        using var inexistente = await clientB.GetAsync(
            $"/api/cadernos/{cadernoA.Id}/secoes/{IdInexistente}");
        Assert.Equal(HttpStatusCode.NotFound, obter.StatusCode);
        // Corpo igual ao de inexistente também no nível seção:
        // não revela em qual nível o registro existe.
        await AssertCorpos404IguaisAsync(inexistente, obter);

        using var atualizar = await clientB.PutAsJsonAsync(
            url,
            new AtualizarSecaoCadernoRequest
            {
                Titulo = "Secao alterada por B"
            });
        Assert.Equal(HttpStatusCode.NotFound, atualizar.StatusCode);

        using var excluir = await clientB.DeleteAsync(url);
        Assert.Equal(HttpStatusCode.NotFound, excluir.StatusCode);

        var secao = await clientA.GetFromJsonAsync<
            SecaoCadernoResponse>(url);
        Assert.Equal(secaoA.Titulo, secao!.Titulo);
        Assert.Equal(1, secao.QuantidadeAnotacoes);
    }

    [Fact]
    public async Task ListarCriarAnotacaoEmSecaoDeOutro_404()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var (cadernoA, secaoA, anotacaoA) =
            await CriarCadeiaAsync(clientA, "anotacoes");
        var urlLista =
            $"/api/cadernos/{cadernoA.Id}/secoes/{secaoA.Id}/anotacoes";

        using var listar = await clientB.GetAsync(urlLista);
        Assert.Equal(HttpStatusCode.NotFound, listar.StatusCode);

        using var criar = await clientB.PostAsJsonAsync(
            urlLista,
            new CriarAnotacaoCadernoRequest
            {
                Titulo = "Anotacao intrusa de B",
                ConteudoMarkdown = "# Intrusa"
            });
        Assert.Equal(HttpStatusCode.NotFound, criar.StatusCode);

        var anotacoesA = await clientA.GetFromJsonAsync<
            List<AnotacaoCadernoResumoResponse>>(urlLista);
        Assert.NotNull(anotacoesA);
        Assert.Single(anotacoesA!);
        Assert.Equal(anotacaoA.Id, anotacoesA![0].Id);
    }

    [Fact]
    public async Task ObterAnotacaoDeOutro_404SemVazarMarkdown()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var (cadernoA, secaoA, anotacaoA) =
            await CriarCadeiaAsync(clientA, "markdown");
        var url = UrlAnotacao(cadernoA.Id, secaoA.Id, anotacaoA.Id);

        using var cruzado = await clientB.GetAsync(url);
        using var inexistente = await clientB.GetAsync(
            UrlAnotacao(cadernoA.Id, secaoA.Id, IdInexistente));
        Assert.Equal(HttpStatusCode.NotFound, cruzado.StatusCode);
        await AssertCorpos404IguaisAsync(inexistente, cruzado);
        var corpo = await cruzado.Content.ReadAsStringAsync();
        Assert.DoesNotContain(anotacaoA.ConteudoMarkdown, corpo);
        Assert.DoesNotContain(anotacaoA.Titulo, corpo);

        using var proprio = await clientA.GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, proprio.StatusCode);
    }

    [Fact]
    public async Task AtualizarExcluirAnotacaoDeOutro_404EIntacta()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var (cadernoA, secaoA, anotacaoA) =
            await CriarCadeiaAsync(clientA, "anotacao");
        var url = UrlAnotacao(cadernoA.Id, secaoA.Id, anotacaoA.Id);

        using var atualizar = await clientB.PutAsJsonAsync(
            url,
            new AtualizarAnotacaoCadernoRequest
            {
                Titulo = "Anotacao alterada por B",
                ConteudoMarkdown = "# Alterado por B"
            });
        Assert.Equal(HttpStatusCode.NotFound, atualizar.StatusCode);

        using var excluir = await clientB.DeleteAsync(url);
        Assert.Equal(HttpStatusCode.NotFound, excluir.StatusCode);

        var anotacao = await clientA.GetFromJsonAsync<
            AnotacaoCadernoResponse>(url);
        Assert.Equal(anotacaoA.Titulo, anotacao!.Titulo);
        Assert.Equal(
            anotacaoA.ConteudoMarkdown, anotacao.ConteudoMarkdown);
    }

    [Fact]
    public async Task CombinacoesDeIdsPropriosComDeOutro_404()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var (cadernoA, secaoA, anotacaoA) =
            await CriarCadeiaAsync(clientA, "combinacao-a");
        var (cadernoB, secaoB, anotacaoB) =
            await CriarCadeiaAsync(clientB, "combinacao-b");

        // Leituras com cadeia mista, nos dois sentidos.
        foreach (var url in new[]
        {
            $"/api/cadernos/{cadernoB.Id}/secoes/{secaoA.Id}",
            $"/api/cadernos/{cadernoA.Id}/secoes/{secaoB.Id}",
            UrlAnotacao(cadernoB.Id, secaoB.Id, anotacaoA.Id),
            UrlAnotacao(cadernoB.Id, secaoA.Id, anotacaoA.Id),
            UrlAnotacao(cadernoA.Id, secaoB.Id, anotacaoB.Id)
        })
        {
            using var resposta = await clientB.GetAsync(url);
            Assert.Equal(
                HttpStatusCode.NotFound, resposta.StatusCode);
        }

        // Escritas com cadeia mista: PUT/DELETE de seção e
        // anotação e listar/criar anotação com caderno próprio
        // e seção alheia também são 404, sem tocar registros.
        using var putSecao = await clientB.PutAsJsonAsync(
            $"/api/cadernos/{cadernoB.Id}/secoes/{secaoA.Id}",
            new AtualizarSecaoCadernoRequest
            {
                Titulo = "Secao alterada por B"
            });
        Assert.Equal(HttpStatusCode.NotFound, putSecao.StatusCode);

        using var deleteSecao = await clientB.DeleteAsync(
            $"/api/cadernos/{cadernoB.Id}/secoes/{secaoA.Id}");
        Assert.Equal(
            HttpStatusCode.NotFound, deleteSecao.StatusCode);

        using var putAnotacao = await clientB.PutAsJsonAsync(
            UrlAnotacao(cadernoB.Id, secaoB.Id, anotacaoA.Id),
            new AtualizarAnotacaoCadernoRequest
            {
                Titulo = "Anotacao alterada por B",
                ConteudoMarkdown = "# Alterado por B"
            });
        Assert.Equal(
            HttpStatusCode.NotFound, putAnotacao.StatusCode);

        using var deleteAnotacao = await clientB.DeleteAsync(
            UrlAnotacao(cadernoB.Id, secaoA.Id, anotacaoA.Id));
        Assert.Equal(
            HttpStatusCode.NotFound, deleteAnotacao.StatusCode);

        var urlListaMista =
            $"/api/cadernos/{cadernoB.Id}/secoes/{secaoA.Id}/anotacoes";
        using var listarMista = await clientB.GetAsync(urlListaMista);
        Assert.Equal(
            HttpStatusCode.NotFound, listarMista.StatusCode);

        using var criarMista = await clientB.PostAsJsonAsync(
            urlListaMista,
            new CriarAnotacaoCadernoRequest
            {
                Titulo = "Anotacao intrusa de B",
                ConteudoMarkdown = "# Intrusa"
            });
        Assert.Equal(
            HttpStatusCode.NotFound, criarMista.StatusCode);

        // Registros de A e de B intactos após todas as tentativas.
        var secao = await clientA.GetFromJsonAsync<
            SecaoCadernoResponse>(
            $"/api/cadernos/{cadernoA.Id}/secoes/{secaoA.Id}");
        Assert.Equal(secaoA.Titulo, secao!.Titulo);
        Assert.Equal(1, secao.QuantidadeAnotacoes);
        var anotacao = await clientA.GetFromJsonAsync<
            AnotacaoCadernoResponse>(
            UrlAnotacao(cadernoA.Id, secaoA.Id, anotacaoA.Id));
        Assert.Equal(
            anotacaoA.ConteudoMarkdown, anotacao!.ConteudoMarkdown);
        var anotacaoPropriaB = await clientB.GetFromJsonAsync<
            AnotacaoCadernoResponse>(
            UrlAnotacao(cadernoB.Id, secaoB.Id, anotacaoB.Id));
        Assert.Equal(
            anotacaoB.ConteudoMarkdown,
            anotacaoPropriaB!.ConteudoMarkdown);
    }

    [Fact]
    public async Task MesmoTituloEntreUsuarios_Sem409()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        // Regressão: sem unicidade de título em nenhum nível.
        var cadernoA = await CriarCadernoAsync(
            clientA, "Titulo compartilhado");
        var cadernoB = await CriarCadernoAsync(
            clientB, "Titulo compartilhado");
        Assert.NotEqual(cadernoA.Id, cadernoB.Id);

        var secaoA = await CriarSecaoAsync(
            clientA, cadernoA.Id, "Secao compartilhada");
        var secaoB = await CriarSecaoAsync(
            clientB, cadernoB.Id, "Secao compartilhada");
        Assert.NotEqual(secaoA.Id, secaoB.Id);

        var anotacaoA = await CriarAnotacaoAsync(
            clientA, cadernoA.Id, secaoA.Id,
            "Anotacao compartilhada", "# De A");
        var anotacaoB = await CriarAnotacaoAsync(
            clientB, cadernoB.Id, secaoB.Id,
            "Anotacao compartilhada", "# De B");
        Assert.NotEqual(anotacaoA.Id, anotacaoB.Id);
    }

    private static string UrlAnotacao(
        int cadernoId, int secaoId, int anotacaoId) =>
        $"/api/cadernos/{cadernoId}/secoes/{secaoId}" +
        $"/anotacoes/{anotacaoId}";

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

    private static async Task<(
        CadernoResponse Caderno,
        SecaoCadernoResponse Secao,
        AnotacaoCadernoResponse Anotacao)> CriarCadeiaAsync(
        HttpClient client, string sufixo)
    {
        var caderno = await CriarCadernoAsync(
            client, $"Caderno {sufixo}");
        var secao = await CriarSecaoAsync(
            client, caderno.Id, $"Secao {sufixo}");
        var anotacao = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id,
            $"Anotacao {sufixo}", $"# Markdown {sufixo}");
        return (caderno, secao, anotacao);
    }

    private static async Task<CadernoResponse> CriarCadernoAsync(
        HttpClient client, string titulo)
    {
        using var resposta = await client.PostAsJsonAsync(
            "/api/cadernos",
            new CriarCadernoRequest { Titulo = titulo });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var caderno = await resposta.Content
            .ReadFromJsonAsync<CadernoResponse>();
        Assert.NotNull(caderno);
        return caderno!;
    }

    private static async Task<SecaoCadernoResponse> CriarSecaoAsync(
        HttpClient client, int cadernoId, string titulo)
    {
        using var resposta = await client.PostAsJsonAsync(
            $"/api/cadernos/{cadernoId}/secoes",
            new CriarSecaoCadernoRequest { Titulo = titulo });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var secao = await resposta.Content
            .ReadFromJsonAsync<SecaoCadernoResponse>();
        Assert.NotNull(secao);
        return secao!;
    }

    private static async Task<AnotacaoCadernoResponse>
        CriarAnotacaoAsync(
            HttpClient client,
            int cadernoId,
            int secaoId,
            string titulo,
            string conteudoMarkdown)
    {
        using var resposta = await client.PostAsJsonAsync(
            $"/api/cadernos/{cadernoId}/secoes/{secaoId}/anotacoes",
            new CriarAnotacaoCadernoRequest
            {
                Titulo = titulo,
                ConteudoMarkdown = conteudoMarkdown
            });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);
        var anotacao = await resposta.Content
            .ReadFromJsonAsync<AnotacaoCadernoResponse>();
        Assert.NotNull(anotacao);
        return anotacao!;
    }
}
