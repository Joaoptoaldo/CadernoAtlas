using System.Net;
using System.Net.Http.Json;
using CadernoAtlas.Api.Contracts.AnotacoesCaderno;
using CadernoAtlas.Api.Contracts.Cadernos;
using CadernoAtlas.Api.Contracts.SecoesCaderno;
using CadernoAtlas.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

public class AnotacoesCadernoTests
{
    [Fact]
    public async Task PostAnotacao_Valida_RetornaCreatedComLocationEConteudo()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);
        var conteudo = "  # Normalização\n\n- 1FN\n- 2FN  \n";

        var response = await client.PostAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}/anotacoes",
            new CriarAnotacaoCadernoRequest
            {
                Titulo = "  Normalização  ",
                ConteudoMarkdown = conteudo
            });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);

        var anotacao = await response.Content
            .ReadFromJsonAsync<AnotacaoCadernoResponse>();

        Assert.NotNull(anotacao);
        Assert.Equal(caderno.Id, anotacao.CadernoId);
        Assert.Equal(secao.Id, anotacao.SecaoCadernoId);
        Assert.Equal("Normalização", anotacao.Titulo);
        Assert.Equal(conteudo, anotacao.ConteudoMarkdown);
        Assert.Equal(anotacao.CriadoEm, anotacao.AtualizadoEm);
        Assert.Equal(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}" +
            $"/anotacoes/{anotacao.Id}",
            response.Headers.Location?.AbsolutePath);
    }

    [Fact]
    public async Task GetAnotacoes_RetornaResumoSemConteudoOrdenadoPorAtualizacao()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);
        var antiga = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id, "Antiga", "conteúdo antigo");
        var recente = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id, "Recente", "conteúdo recente");
        await DefinirAtualizadoEmAsync(
            factory, antiga.Id, DateTime.UtcNow.AddDays(-2));
        await DefinirAtualizadoEmAsync(
            factory, recente.Id, DateTime.UtcNow.AddDays(-1));

        var response = await client.GetAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}/anotacoes");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var json = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("conteudoMarkdown", json);
        Assert.DoesNotContain("conteúdo antigo", json);
        Assert.DoesNotContain("conteúdo recente", json);

        var anotacoes = await response.Content
            .ReadFromJsonAsync<List<AnotacaoCadernoResumoResponse>>();

        Assert.NotNull(anotacoes);
        Assert.Equal(
            new[] { recente.Id, antiga.Id },
            anotacoes.Select(anotacao => anotacao.Id));
        Assert.All(
            anotacoes,
            anotacao =>
            {
                Assert.Equal(caderno.Id, anotacao.CadernoId);
                Assert.Equal(secao.Id, anotacao.SecaoCadernoId);
            });
    }

    [Fact]
    public async Task GetAnotacao_Existente_RetornaConteudoCompleto()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);
        var conteudo = "# Título\n\nParágrafo\n\n```sql\nSELECT 1;\n```";
        var criada = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id, "Consulta", conteudo);

        var detalhe = await client.GetFromJsonAsync<
            AnotacaoCadernoResponse>(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}" +
            $"/anotacoes/{criada.Id}");

        Assert.NotNull(detalhe);
        Assert.Equal(conteudo, detalhe.ConteudoMarkdown);
    }

    [Fact]
    public async Task PutAnotacao_Existente_AtualizaTituloConteudoEAtualizadoEm()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);
        var criada = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id, "Original", "# Original");
        var passado = criada.CriadoEm.AddDays(-1);
        await DefinirAtualizadoEmAsync(factory, criada.Id, passado);
        var novoConteudo = "  # Novo\n\nTexto preservado  \n";

        var response = await client.PutAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}" +
            $"/anotacoes/{criada.Id}",
            new AtualizarAnotacaoCadernoRequest
            {
                Titulo = "  Atualizada  ",
                ConteudoMarkdown = novoConteudo
            });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var atualizada = await response.Content
            .ReadFromJsonAsync<AnotacaoCadernoResponse>();

        Assert.NotNull(atualizada);
        Assert.Equal("Atualizada", atualizada.Titulo);
        Assert.Equal(novoConteudo, atualizada.ConteudoMarkdown);
        Assert.Equal(criada.CriadoEm, atualizada.CriadoEm);
        Assert.True(atualizada.AtualizadoEm > passado);
    }

    [Fact]
    public async Task DeleteAnotacao_Existente_RetornaNoContent()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);
        var criada = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id, "Excluir", "# Excluir");

        var response = await client.DeleteAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}" +
            $"/anotacoes/{criada.Id}");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);

        var consulta = await client.GetAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}" +
            $"/anotacoes/{criada.Id}");

        Assert.Equal(HttpStatusCode.NotFound, consulta.StatusCode);
    }

    [Fact]
    public async Task Anotacao_Inexistente_RetornaNotFound()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);
        var baseUrl =
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}/anotacoes/999";

        var detalhe = await client.GetAsync(baseUrl);
        var atualizacao = await client.PutAsJsonAsync(
            baseUrl,
            new AtualizarAnotacaoCadernoRequest
            {
                Titulo = "Título",
                ConteudoMarkdown = "# Título"
            });
        var exclusao = await client.DeleteAsync(baseUrl);

        Assert.Equal(HttpStatusCode.NotFound, detalhe.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, atualizacao.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, exclusao.StatusCode);
    }

    [Fact]
    public async Task Anotacoes_SecaoInexistente_RetornaNotFound()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);
        var baseUrl = $"/api/cadernos/{caderno.Id}/secoes/999/anotacoes";

        var lista = await client.GetAsync(baseUrl);
        var detalhe = await client.GetAsync($"{baseUrl}/1");
        var criacao = await client.PostAsJsonAsync(
            baseUrl,
            new CriarAnotacaoCadernoRequest
            {
                Titulo = "Título",
                ConteudoMarkdown = "# Título"
            });
        var atualizacao = await client.PutAsJsonAsync(
            $"{baseUrl}/1",
            new AtualizarAnotacaoCadernoRequest
            {
                Titulo = "Título",
                ConteudoMarkdown = "# Título"
            });
        var exclusao = await client.DeleteAsync($"{baseUrl}/1");

        Assert.Equal(HttpStatusCode.NotFound, lista.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, detalhe.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, criacao.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, atualizacao.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, exclusao.StatusCode);
    }

    [Fact]
    public async Task Anotacoes_CadernoIncompativel_RetornaNotFound()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);
        var outroCaderno = await CriarCadernoAsync(client, "Outro");
        var criada = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id, "Original", "# Original");
        var baseUrl =
            $"/api/cadernos/{outroCaderno.Id}/secoes/{secao.Id}/anotacoes";

        var lista = await client.GetAsync(baseUrl);
        var detalhe = await client.GetAsync($"{baseUrl}/{criada.Id}");
        var criacao = await client.PostAsJsonAsync(
            baseUrl,
            new CriarAnotacaoCadernoRequest
            {
                Titulo = "Outra",
                ConteudoMarkdown = "# Outra"
            });
        var atualizacao = await client.PutAsJsonAsync(
            $"{baseUrl}/{criada.Id}",
            new AtualizarAnotacaoCadernoRequest
            {
                Titulo = "Alterada",
                ConteudoMarkdown = "# Alterada"
            });
        var exclusao = await client.DeleteAsync($"{baseUrl}/{criada.Id}");

        Assert.Equal(HttpStatusCode.NotFound, lista.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, detalhe.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, criacao.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, atualizacao.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, exclusao.StatusCode);

        var original = await client.GetFromJsonAsync<
            AnotacaoCadernoResponse>(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}" +
            $"/anotacoes/{criada.Id}");

        Assert.NotNull(original);
        Assert.Equal("Original", original.Titulo);
        Assert.Equal("# Original", original.ConteudoMarkdown);
    }

    [Fact]
    public async Task Anotacao_DeOutraSecao_RetornaNotFoundENaoAltera()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);
        var outraSecao = await CriarSecaoAsync(
            client, caderno.Id, "Outra seção");
        var criada = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id, "Original", "# Original");
        var baseUrl =
            $"/api/cadernos/{caderno.Id}/secoes/{outraSecao.Id}" +
            $"/anotacoes/{criada.Id}";

        var detalhe = await client.GetAsync(baseUrl);
        var atualizacao = await client.PutAsJsonAsync(
            baseUrl,
            new AtualizarAnotacaoCadernoRequest
            {
                Titulo = "Alterada",
                ConteudoMarkdown = "# Alterada"
            });
        var exclusao = await client.DeleteAsync(baseUrl);

        Assert.Equal(HttpStatusCode.NotFound, detalhe.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, atualizacao.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, exclusao.StatusCode);

        var original = await client.GetFromJsonAsync<
            AnotacaoCadernoResponse>(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}" +
            $"/anotacoes/{criada.Id}");

        Assert.NotNull(original);
        Assert.Equal("Original", original.Titulo);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   \n\t  ")]
    public async Task PostAnotacao_ConteudoVazio_RetornaBadRequest(
        string conteudo)
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}/anotacoes",
            new CriarAnotacaoCadernoRequest
            {
                Titulo = "Título",
                ConteudoMarkdown = conteudo
            });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   \n\t  ")]
    public async Task PutAnotacao_ConteudoVazio_RetornaBadRequest(
        string conteudo)
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);
        var criada = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id, "Original", "# Original");

        var response = await client.PutAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}" +
            $"/anotacoes/{criada.Id}",
            new AtualizarAnotacaoCadernoRequest
            {
                Titulo = "Título",
                ConteudoMarkdown = conteudo
            });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task PostAnotacao_ConteudoNoLimite_RetornaCreated()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}/anotacoes",
            new CriarAnotacaoCadernoRequest
            {
                Titulo = "Limite",
                ConteudoMarkdown = new string('a', 50000)
            });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    }

    [Fact]
    public async Task PostAnotacao_ConteudoAcimaDoLimite_RetornaBadRequest()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}/anotacoes",
            new CriarAnotacaoCadernoRequest
            {
                Titulo = "Limite",
                ConteudoMarkdown = new string('a', 50001)
            });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task PutAnotacao_ConteudoAcimaDoLimite_RetornaBadRequest()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);
        var criada = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id, "Original", "# Original");

        var response = await client.PutAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}" +
            $"/anotacoes/{criada.Id}",
            new AtualizarAnotacaoCadernoRequest
            {
                Titulo = "Limite",
                ConteudoMarkdown = new string('a', 50001)
            });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Theory]
    [InlineData("A")]
    [InlineData("   ")]
    public async Task PostAnotacao_TituloInvalido_RetornaBadRequest(
        string titulo)
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}/anotacoes",
            new CriarAnotacaoCadernoRequest
            {
                Titulo = titulo,
                ConteudoMarkdown = "# Conteúdo"
            });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Anotacao_TituloNosLimitesEAcimaDoLimite()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);
        var url =
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}/anotacoes";

        var minimo = await client.PostAsJsonAsync(
            url,
            new CriarAnotacaoCadernoRequest
            {
                Titulo = "ab",
                ConteudoMarkdown = "# Conteúdo"
            });
        var maximo = await client.PostAsJsonAsync(
            url,
            new CriarAnotacaoCadernoRequest
            {
                Titulo = new string('a', 150),
                ConteudoMarkdown = "# Conteúdo"
            });
        var acima = await client.PostAsJsonAsync(
            url,
            new CriarAnotacaoCadernoRequest
            {
                Titulo = new string('a', 151),
                ConteudoMarkdown = "# Conteúdo"
            });

        Assert.Equal(HttpStatusCode.Created, minimo.StatusCode);
        Assert.Equal(HttpStatusCode.Created, maximo.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, acima.StatusCode);
    }

    [Fact]
    public async Task PostAnotacao_TitulosDuplicados_SaoPermitidos()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);

        var primeira = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id, "Repetida", "# Um");
        var segunda = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id, "Repetida", "# Dois");

        Assert.NotEqual(primeira.Id, segunda.Id);
    }

    [Theory]
    [InlineData(1, HttpStatusCode.BadRequest)]
    [InlineData(76, HttpStatusCode.Created)]
    [InlineData(150, HttpStatusCode.Created)]
    [InlineData(151, HttpStatusCode.BadRequest)]
    public async Task PostAnotacao_TituloComEmojis_ContaCaracteresUnicode(
        int quantidade,
        HttpStatusCode esperado)
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}/anotacoes",
            new CriarAnotacaoCadernoRequest
            {
                Titulo = RepetirEmoji(quantidade),
                ConteudoMarkdown = "# Conteúdo"
            });

        Assert.Equal(esperado, response.StatusCode);
    }

    [Fact]
    public async Task Anotacao_ConteudoComEmojis_ContaCaracteresUnicode()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);
        var url =
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}/anotacoes";

        var noLimite = await client.PostAsJsonAsync(
            url,
            new CriarAnotacaoCadernoRequest
            {
                Titulo = "Limite",
                ConteudoMarkdown = RepetirEmoji(50000)
            });
        var acimaDoLimite = await client.PostAsJsonAsync(
            url,
            new CriarAnotacaoCadernoRequest
            {
                Titulo = "Limite",
                ConteudoMarkdown = RepetirEmoji(50001)
            });

        Assert.Equal(HttpStatusCode.Created, noLimite.StatusCode);
        Assert.Equal(
            HttpStatusCode.BadRequest, acimaDoLimite.StatusCode);

        var criada = await noLimite.Content
            .ReadFromJsonAsync<AnotacaoCadernoResponse>();
        Assert.NotNull(criada);
        Assert.Equal(
            RepetirEmoji(50000), criada.ConteudoMarkdown);

        var atualizacaoAcimaDoLimite = await client.PutAsJsonAsync(
            $"{url}/{criada.Id}",
            new AtualizarAnotacaoCadernoRequest
            {
                Titulo = "Limite",
                ConteudoMarkdown = RepetirEmoji(50001)
            });

        Assert.Equal(
            HttpStatusCode.BadRequest,
            atualizacaoAcimaDoLimite.StatusCode);
    }

    [Fact]
    public async Task Anotacao_CaractereNulo_RetornaBadRequest()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var (caderno, secao) = await CriarCadernoESecaoAsync(client);
        var criada = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id, "Original", "# Original");
        var url =
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}/anotacoes";

        var criacaoTitulo = await client.PostAsJsonAsync(
            url,
            new CriarAnotacaoCadernoRequest
            {
                Titulo = "Tí\0tulo",
                ConteudoMarkdown = "# Conteúdo"
            });
        var criacaoConteudo = await client.PostAsJsonAsync(
            url,
            new CriarAnotacaoCadernoRequest
            {
                Titulo = "Título",
                ConteudoMarkdown = "# Conte\0údo"
            });
        var atualizacaoTitulo = await client.PutAsJsonAsync(
            $"{url}/{criada.Id}",
            new AtualizarAnotacaoCadernoRequest
            {
                Titulo = "Tí\0tulo",
                ConteudoMarkdown = "# Conteúdo"
            });
        var atualizacaoConteudo = await client.PutAsJsonAsync(
            $"{url}/{criada.Id}",
            new AtualizarAnotacaoCadernoRequest
            {
                Titulo = "Título",
                ConteudoMarkdown = "# Conte\0údo"
            });

        Assert.Equal(
            HttpStatusCode.BadRequest, criacaoTitulo.StatusCode);
        Assert.Equal(
            HttpStatusCode.BadRequest, criacaoConteudo.StatusCode);
        Assert.Equal(
            HttpStatusCode.BadRequest, atualizacaoTitulo.StatusCode);
        Assert.Equal(
            HttpStatusCode.BadRequest, atualizacaoConteudo.StatusCode);
    }

    private static string RepetirEmoji(int quantidade)
    {
        return string.Concat(
            Enumerable.Repeat("\U0001F600", quantidade));
    }

    private static async Task DefinirAtualizadoEmAsync(
        CustomWebApplicationFactory factory,
        int anotacaoId,
        DateTime atualizadoEm)
    {
        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider
            .GetRequiredService<AppDbContext>();
        var anotacao = await dbContext.AnotacoesCaderno
            .SingleAsync(anotacao => anotacao.Id == anotacaoId);
        anotacao.AtualizadoEm = atualizadoEm;
        await dbContext.SaveChangesAsync();
    }

    private static async Task<(CadernoResponse, SecaoCadernoResponse)>
        CriarCadernoESecaoAsync(HttpClient client)
    {
        var caderno = await CriarCadernoAsync(client);
        var secao = await CriarSecaoAsync(
            client, caderno.Id, "Banco de Dados");

        return (caderno, secao);
    }

    private static async Task<CadernoResponse> CriarCadernoAsync(
        HttpClient client,
        string titulo = "Preparação")
    {
        var response = await client.PostAsJsonAsync(
            "/api/cadernos",
            new CriarCadernoRequest { Titulo = titulo });
        response.EnsureSuccessStatusCode();

        var caderno = await response.Content
            .ReadFromJsonAsync<CadernoResponse>();
        Assert.NotNull(caderno);

        return caderno;
    }

    private static async Task<SecaoCadernoResponse> CriarSecaoAsync(
        HttpClient client,
        int cadernoId,
        string titulo)
    {
        var response = await client.PostAsJsonAsync(
            $"/api/cadernos/{cadernoId}/secoes",
            new CriarSecaoCadernoRequest { Titulo = titulo });
        response.EnsureSuccessStatusCode();

        var secao = await response.Content
            .ReadFromJsonAsync<SecaoCadernoResponse>();
        Assert.NotNull(secao);

        return secao;
    }

    private static async Task<AnotacaoCadernoResponse> CriarAnotacaoAsync(
        HttpClient client,
        int cadernoId,
        int secaoId,
        string titulo,
        string conteudo)
    {
        var response = await client.PostAsJsonAsync(
            $"/api/cadernos/{cadernoId}/secoes/{secaoId}/anotacoes",
            new CriarAnotacaoCadernoRequest
            {
                Titulo = titulo,
                ConteudoMarkdown = conteudo
            });
        response.EnsureSuccessStatusCode();

        var anotacao = await response.Content
            .ReadFromJsonAsync<AnotacaoCadernoResponse>();
        Assert.NotNull(anotacao);

        return anotacao;
    }
}
