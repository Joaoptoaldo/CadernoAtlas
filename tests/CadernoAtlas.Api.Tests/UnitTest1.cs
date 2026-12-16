using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CadernoAtlas.Api.Services.ConcursosExternos;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

public class ConcursosTests
{
    [Fact]
    public async Task ImportarConcurso_RetornaProvenienciaRegistrada()
    {
        var provider = new FakeConcursoProvider();

        using var factory = new CustomWebApplicationFactory(
            concursoProvider: provider);

        await factory.InicializarBancoAsync();

        using var client = factory.CreateClient();

        var request = new
        {
            nome = "Concurso Importado",
            orgao = "Órgão de Teste",
            banca = "FGV",
            numeroEdital = "001/2026"
        };

        var resposta = await client.PostAsJsonAsync(
            "/api/concursos/descobertas/concurso-importar-teste/importar",
            request);

        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);

        var concurso = await resposta.Content
            .ReadFromJsonAsync<JsonElement>();

        Assert.Equal(
            "Concurso Importado",
            concurso.GetProperty("nome").GetString());

        var origens = concurso.GetProperty("origensExternas");

        Assert.Equal(1, origens.GetArrayLength());

        var origem = origens[0];

        Assert.Equal(
            "vagalix",
            origem.GetProperty("codigoFonte").GetString());

        Assert.Equal(
            "concurso-importar-teste",
            origem.GetProperty("identificadorExterno").GetString());

        Assert.Equal(
            "Vagalix",
            origem.GetProperty("nomeFonte").GetString());

        Assert.Equal(
            "CC BY 4.0",
            origem.GetProperty("licenca").GetString());

        Assert.Equal(
            "Fonte: Vagalix, dados abertos sob licença CC BY 4.0",
            origem.GetProperty("atribuicao").GetString());

        var id = concurso.GetProperty("id").GetInt32();

        var consulta = await client.GetAsync($"/api/concursos/{id}");

        Assert.Equal(HttpStatusCode.OK, consulta.StatusCode);

        var concursoConsultado = await consulta.Content
            .ReadFromJsonAsync<JsonElement>();

        Assert.Equal(
            "concurso-importar-teste",
            concursoConsultado
                .GetProperty("origensExternas")[0]
                .GetProperty("identificadorExterno")
                .GetString());
    }

    [Fact]
    public async Task PutConcurso_ComOrigemExterna_PreservaProveniencia()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();

        int concursoId;

        using (var scope = factory.Services.CreateScope())
        {
            var dbContext = scope.ServiceProvider
                .GetRequiredService<AppDbContext>();

            var concurso = new Concurso
            {
                UsuarioId = factory.UsuarioIdTeste,
                Nome = "Concurso Original",
                Orgao = "Órgão Original"
            };

            concurso.OrigensExternas.Add(new ConcursoOrigemExterna
            {
                UsuarioId = factory.UsuarioIdTeste,
                CodigoFonte = "vagalix",
                IdentificadorExterno = "concurso-put-teste",
                NomeFonte = "Vagalix",
                UrlFonte = "https://www.vagalix.com.br/dados/",
                Licenca = "CC BY 4.0",
                Atribuicao = "Fonte: Vagalix, dados abertos sob licença CC BY 4.0"
            });

            dbContext.Concursos.Add(concurso);
            await dbContext.SaveChangesAsync();

            concursoId = concurso.Id;
        }

        using var client = factory.CreateClient();

        var atualizacao = new
        {
            nome = "Concurso Atualizado",
            orgao = "Órgão Atualizado",
            banca = "FCC",
            numeroEdital = "002/2026",
            dataPublicacao = "2026-10-05",
            dataProva = "2026-12-20"
        };

        var resposta = await client.PutAsJsonAsync(
            $"/api/concursos/{concursoId}",
            atualizacao);

        Assert.Equal(HttpStatusCode.OK, resposta.StatusCode);

        var concursoAtualizado = await resposta.Content
            .ReadFromJsonAsync<JsonElement>();

        Assert.Equal(
            "Concurso Atualizado",
            concursoAtualizado.GetProperty("nome").GetString());

        var origens = concursoAtualizado.GetProperty("origensExternas");

        Assert.Equal(1, origens.GetArrayLength());

        Assert.Equal(
            "vagalix",
            origens[0].GetProperty("codigoFonte").GetString());

        Assert.Equal(
            "concurso-put-teste",
            origens[0].GetProperty("identificadorExterno").GetString());

        // Confirma também que a origem continua persistida após a atualização.
        var consulta = await client.GetAsync(
            $"/api/concursos/{concursoId}");

        Assert.Equal(HttpStatusCode.OK, consulta.StatusCode);

        var concursoConsultado = await consulta.Content
            .ReadFromJsonAsync<JsonElement>();

        Assert.Equal(
            1,
            concursoConsultado.GetProperty("origensExternas").GetArrayLength());
    }

    [Fact]
    public async Task GetConcursos_ComOrigemExterna_RetornaProvenienciaNaListaEDetalhe()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();

        int concursoId;

        // Prepara um concurso importado diretamente no banco de teste.
        using (var scope = factory.Services.CreateScope())
        {
            var dbContext = scope.ServiceProvider
                .GetRequiredService<AppDbContext>();

            var concurso = new Concurso
            {
                UsuarioId = factory.UsuarioIdTeste,
                Nome = "Concurso Importado",
                Orgao = "Órgão de Teste"
            };

            concurso.OrigensExternas.Add(new ConcursoOrigemExterna
            {
                UsuarioId = factory.UsuarioIdTeste,
                CodigoFonte = "vagalix",
                IdentificadorExterno = "concurso-teste",
                NomeFonte = "Vagalix",
                UrlFonte = "https://www.vagalix.com.br/dados/",
                UrlOrigem = "https://www.vagalix.com.br/concursos/",
                Licenca = "CC BY 4.0",
                UrlLicenca = "https://creativecommons.org/licenses/by/4.0/",
                Atribuicao = "Fonte: Vagalix, dados abertos sob licença CC BY 4.0",
                DataReferenciaCatalogo = new DateOnly(2026, 12, 10),
                CatalogoAtualizadoEm = new DateTimeOffset(
                    2026, 12, 10, 12, 0, 0, TimeSpan.Zero),
                ImportadoEmUtc = new DateTimeOffset(
                    2026, 12, 10, 12, 30, 0, TimeSpan.Zero)
            });

            dbContext.Concursos.Add(concurso);
            await dbContext.SaveChangesAsync();

            concursoId = concurso.Id;
        }

        using var client = factory.CreateClient();

        // Verifica a listagem.
        var respostaLista = await client.GetAsync("/api/concursos");

        Assert.Equal(HttpStatusCode.OK, respostaLista.StatusCode);

        var concursos = await respostaLista.Content
            .ReadFromJsonAsync<List<JsonElement>>();

        Assert.NotNull(concursos);

        var concursoNaLista = Assert.Single(
            concursos,
            item => item.GetProperty("id").GetInt32() == concursoId);

        var origemNaLista = concursoNaLista.GetProperty("origensExternas");

        Assert.Equal(JsonValueKind.Array, origemNaLista.ValueKind);
        Assert.Equal(1, origemNaLista.GetArrayLength());
        Assert.Equal(
            "vagalix",
            origemNaLista[0].GetProperty("codigoFonte").GetString());

        // Verifica a consulta individual.
        var respostaDetalhe = await client.GetAsync(
            $"/api/concursos/{concursoId}");

        Assert.Equal(HttpStatusCode.OK, respostaDetalhe.StatusCode);

        var concursoDetalhe = await respostaDetalhe.Content
            .ReadFromJsonAsync<JsonElement>();

        var origemDetalhe = concursoDetalhe
            .GetProperty("origensExternas");

        Assert.Equal(1, origemDetalhe.GetArrayLength());
        Assert.Equal(
            "concurso-teste",
            origemDetalhe[0].GetProperty("identificadorExterno").GetString());

        Assert.Equal(
            "CC BY 4.0",
            origemDetalhe[0].GetProperty("licenca").GetString());
    }

    [Fact]
    public async Task GetConcurso_Existente_RetornaConcurso()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();

        using var client = factory.CreateClient();

        var request = new
        {
            nome = "Concurso para Consulta",
            orgao = "Órgão de Teste",
            banca = "FGV"
        };

        var cadastro = await client.PostAsJsonAsync(
            "/api/concursos",
            request);

        Assert.Equal(
            HttpStatusCode.Created,
            cadastro.StatusCode);

        var concursoCriado = await cadastro.Content
            .ReadFromJsonAsync<JsonElement>();

        var id = concursoCriado.GetProperty("id").GetInt32();

        var response = await client.GetAsync(
            $"/api/concursos/{id}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var concurso = await response.Content
            .ReadFromJsonAsync<JsonElement>();

        Assert.Equal(
            "Concurso para Consulta",
            concurso.GetProperty("nome").GetString());
    }

    [Fact]
    public async Task PostConcursos_ComNomeEmBranco_RetornaBadRequest()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();

        using var client = factory.CreateClient();

        var request = new
        {
            nome = "   ",
            orgao = "Órgão de Teste",
            banca = "FGV"
        };

        var response = await client.PostAsJsonAsync(
            "/api/concursos",
            request);

        Assert.Equal(
            HttpStatusCode.BadRequest,
            response.StatusCode);
    }

    [Fact]
    public async Task GetConcurso_Inexistente_RetornaNotFound()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();

        using var client = factory.CreateClient();

        var response = await client.GetAsync("/api/concursos/99999");

        Assert.Equal(
            HttpStatusCode.NotFound,
            response.StatusCode);
    }

    [Fact]
    public async Task PutConcurso_Existente_AtualizaDadosERetornaOk()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();

        using var client = factory.CreateClient();

        var cadastro = new
        {
            nome = "Concurso Original",
            orgao = "Órgão Original",
            banca = "FGV"
        };

        var respostaCadastro = await client.PostAsJsonAsync(
            "/api/concursos",
            cadastro);

        Assert.Equal(
            HttpStatusCode.Created,
            respostaCadastro.StatusCode);

        var concursoCriado = await respostaCadastro.Content
            .ReadFromJsonAsync<JsonElement>();

        var id = concursoCriado.GetProperty("id").GetInt32();

        var atualizacao = new
        {
            nome = "Concurso Atualizado",
            orgao = "Órgão Atualizado",
            banca = "FCC",
            numeroEdital = "002/2026",
            dataPublicacao = "2026-10-05",
            dataProva = "2026-12-20"
        };

        var respostaAtualizacao = await client.PutAsJsonAsync(
            $"/api/concursos/{id}",
            atualizacao);

        Assert.Equal(
            HttpStatusCode.OK,
            respostaAtualizacao.StatusCode);

        var concursoAtualizado = await respostaAtualizacao.Content
            .ReadFromJsonAsync<JsonElement>();

        Assert.Equal(
            "Concurso Atualizado",
            concursoAtualizado.GetProperty("nome").GetString());

        Assert.Equal(
            "Órgão Atualizado",
            concursoAtualizado.GetProperty("orgao").GetString());
    }

    [Fact]
    public async Task PutConcurso_Inexistente_RetornaNotFound()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();

        using var client = factory.CreateClient();

        var atualizacao = new
        {
            nome = "Concurso Atualizado",
            orgao = "Órgão Atualizado",
            banca = "FCC"
        };

        var response = await client.PutAsJsonAsync(
            "/api/concursos/99999",
            atualizacao);

        Assert.Equal(
            HttpStatusCode.NotFound,
            response.StatusCode);
    }
    [Fact]
    public async Task DeleteConcurso_Inexistente_RetornaNotFound()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();

        using var client = factory.CreateClient();

        var response = await client.DeleteAsync("/api/concursos/99999");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task DeleteConcurso_Existente_RetornaNoContent()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();

        using var client = factory.CreateClient();

        var request = new
        {
            nome = "Concurso para Exclusão",
            orgao = "Órgão de Teste",
            banca = "FGV"
        };

        var cadastro = await client.PostAsJsonAsync(
            "/api/concursos",
            request);

        Assert.Equal(HttpStatusCode.Created, cadastro.StatusCode);

        var concurso = await cadastro.Content
            .ReadFromJsonAsync<JsonElement>();

        var id = concurso.GetProperty("id").GetInt32();

        var response = await client.DeleteAsync(
            $"/api/concursos/{id}");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }
    [Fact]
    public async Task GetConcursos_SemRegistros_RetornaListaVazia()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();

        using var client = factory.CreateClient();

        var response = await client.GetAsync("/api/concursos");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var concursos = await response.Content
            .ReadFromJsonAsync<List<JsonElement>>();

        Assert.NotNull(concursos);
        Assert.Empty(concursos);
    }

    [Fact]
    public async Task PostConcursos_ComDadosValidos_RetornaCreated()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();

        using var client = factory.CreateClient();

        var request = new
        {
            nome = "Concurso de Teste",
            orgao = "Órgão de Teste",
            banca = "FGV",
            numeroEdital = "001/2026",
            dataPublicacao = "2026-10-01",
            dataProva = "2026-12-15"
        };

        var response = await client.PostAsJsonAsync(
            "/api/concursos",
            request);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);

        var concurso = await response.Content
            .ReadFromJsonAsync<JsonElement>();

        Assert.Equal(
            "Concurso de Teste",
            concurso.GetProperty("nome").GetString());

        var origens = concurso.GetProperty("origensExternas");

        Assert.Equal(JsonValueKind.Array, origens.ValueKind);
        Assert.Empty(origens.EnumerateArray());
    }

    [Fact]
    public async Task PostConcursos_SemNome_RetornaBadRequest()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();

        using var client = factory.CreateClient();

        var request = new
        {
            nome = "",
            orgao = "Órgão de Teste",
            banca = "FGV",
            numeroEdital = "001/2026",
            dataPublicacao = "2026-10-01",
            dataProva = "2026-12-15"
        };

        var response = await client.PostAsJsonAsync(
            "/api/concursos",
            request);

        Assert.Equal(
            HttpStatusCode.BadRequest,
            response.StatusCode);
    }

    private sealed class FakeConcursoProvider : IConcursoProvider
    {
        public string CodigoFonte => "vagalix";

        public Task<CatalogoConcursosExternos> ObterConcursosAbertosAsync(
            CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();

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
                "concurso-importar-teste",
                "Órgão de Teste",
                "Federal",
                "RS",
                "Santa Maria",
                "FGV",
                10,
                false,
                null,
                null,
                null,
                null,
                ["superior"],
                null,
                null,
                new DateOnly(2027, 1, 10),
                new Uri(
                    "https://www.vagalix.com.br/concursos/concurso-importar-teste"),
                new Uri(
                    "https://www.vagalix.com.br/editais/concurso-teste.pdf"),
                new DateOnly(2026, 12, 10));

            return Task.FromResult(
                new CatalogoConcursosExternos(
                    metadados,
                    [descoberta]));
        }
    }
}