using System.Net;
using System.Net.Http.Json;
using CadernoAtlas.Api.Contracts.AnotacoesCaderno;
using CadernoAtlas.Api.Contracts.Cadernos;
using CadernoAtlas.Api.Contracts.SecoesCaderno;
using CadernoAtlas.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

public class SecoesCadernoTests
{
    [Fact]
    public async Task PostSecao_Valida_RetornaCreatedComLocationEQuantidadeZero()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes",
            new CriarSecaoCadernoRequest { Titulo = "  Banco de Dados  " });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);

        var secao = await response.Content
            .ReadFromJsonAsync<SecaoCadernoResponse>();

        Assert.NotNull(secao);
        Assert.Equal(caderno.Id, secao.CadernoId);
        Assert.Equal("Banco de Dados", secao.Titulo);
        Assert.Equal(0, secao.QuantidadeAnotacoes);
        Assert.Equal(secao.CriadoEm, secao.AtualizadoEm);
        Assert.Equal(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}",
            response.Headers.Location?.AbsolutePath);
    }

    [Fact]
    public async Task GetSecoes_OrdenaPorTituloEContaAnotacoes()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);
        var programacao = await CriarSecaoAsync(
            client, caderno.Id, "Programação");
        var banco = await CriarSecaoAsync(
            client, caderno.Id, "Banco de Dados");
        await CriarAnotacaoAsync(client, caderno.Id, banco.Id, "Modelo");
        await CriarAnotacaoAsync(client, caderno.Id, banco.Id, "Índices");

        var secoes = await client.GetFromJsonAsync<
            List<SecaoCadernoResponse>>(
            $"/api/cadernos/{caderno.Id}/secoes");

        Assert.NotNull(secoes);
        Assert.Equal(
            new[] { banco.Id, programacao.Id },
            secoes.Select(secao => secao.Id));
        Assert.Equal(2, secoes[0].QuantidadeAnotacoes);
        Assert.Equal(0, secoes[1].QuantidadeAnotacoes);
    }

    [Fact]
    public async Task GetSecao_Existente_RetornaDetalheComQuantidade()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);
        var secao = await CriarSecaoAsync(client, caderno.Id, "Redes");
        await CriarAnotacaoAsync(client, caderno.Id, secao.Id, "TCP");

        var detalhe = await client.GetFromJsonAsync<SecaoCadernoResponse>(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}");

        Assert.NotNull(detalhe);
        Assert.Equal("Redes", detalhe.Titulo);
        Assert.Equal(1, detalhe.QuantidadeAnotacoes);
    }

    [Fact]
    public async Task PutSecao_Existente_AtualizaTituloEAtualizadoEm()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);
        var secao = await CriarSecaoAsync(client, caderno.Id, "Redes");
        await CriarAnotacaoAsync(client, caderno.Id, secao.Id, "TCP");
        var passado = await DefinirAtualizadoEmNoPassadoAsync(
            factory, secao.Id);

        var response = await client.PutAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}",
            new AtualizarSecaoCadernoRequest
            {
                Titulo = "  Redes de Computadores  "
            });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var atualizada = await response.Content
            .ReadFromJsonAsync<SecaoCadernoResponse>();

        Assert.NotNull(atualizada);
        Assert.Equal("Redes de Computadores", atualizada.Titulo);
        Assert.Equal(secao.CriadoEm, atualizada.CriadoEm);
        Assert.True(atualizada.AtualizadoEm > passado);
        Assert.Equal(1, atualizada.QuantidadeAnotacoes);
    }

    [Fact]
    public async Task DeleteSecao_SemAnotacoes_RetornaNoContent()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);
        var secao = await CriarSecaoAsync(client, caderno.Id, "Redes");

        var response = await client.DeleteAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);

        var consulta = await client.GetAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}");

        Assert.Equal(HttpStatusCode.NotFound, consulta.StatusCode);
    }

    [Fact]
    public async Task DeleteSecao_ComAnotacoes_RemoveAnotacoesEmCascata()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);
        var secao = await CriarSecaoAsync(client, caderno.Id, "Redes");
        var anotacao = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id, "TCP");

        var response = await client.DeleteAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);

        var consultaAnotacao = await client.GetAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}" +
            $"/anotacoes/{anotacao.Id}");
        var listaAnotacoes = await client.GetAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}/anotacoes");

        Assert.Equal(HttpStatusCode.NotFound, consultaAnotacao.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, listaAnotacoes.StatusCode);
    }

    [Fact]
    public async Task DeleteCaderno_RemoveSecoesEAnotacoesEmCascata()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);
        var secao = await CriarSecaoAsync(client, caderno.Id, "Redes");
        var anotacao = await CriarAnotacaoAsync(
            client, caderno.Id, secao.Id, "TCP");

        var response = await client.DeleteAsync(
            $"/api/cadernos/{caderno.Id}");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);

        var listaSecoes = await client.GetAsync(
            $"/api/cadernos/{caderno.Id}/secoes");
        var consultaSecao = await client.GetAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}");
        var consultaAnotacao = await client.GetAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}" +
            $"/anotacoes/{anotacao.Id}");

        Assert.Equal(HttpStatusCode.NotFound, listaSecoes.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, consultaSecao.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, consultaAnotacao.StatusCode);
    }

    [Fact]
    public async Task Secoes_CadernoInexistente_RetornaNotFound()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();

        var lista = await client.GetAsync("/api/cadernos/999/secoes");
        var detalhe = await client.GetAsync("/api/cadernos/999/secoes/1");
        var criacao = await client.PostAsJsonAsync(
            "/api/cadernos/999/secoes",
            new CriarSecaoCadernoRequest { Titulo = "Redes" });
        var atualizacao = await client.PutAsJsonAsync(
            "/api/cadernos/999/secoes/1",
            new AtualizarSecaoCadernoRequest { Titulo = "Redes" });
        var exclusao = await client.DeleteAsync("/api/cadernos/999/secoes/1");

        Assert.Equal(HttpStatusCode.NotFound, lista.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, detalhe.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, criacao.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, atualizacao.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, exclusao.StatusCode);
    }

    [Fact]
    public async Task Secao_Inexistente_RetornaNotFound()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);

        var detalhe = await client.GetAsync(
            $"/api/cadernos/{caderno.Id}/secoes/999");
        var atualizacao = await client.PutAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes/999",
            new AtualizarSecaoCadernoRequest { Titulo = "Redes" });
        var exclusao = await client.DeleteAsync(
            $"/api/cadernos/{caderno.Id}/secoes/999");

        Assert.Equal(HttpStatusCode.NotFound, detalhe.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, atualizacao.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, exclusao.StatusCode);
    }

    [Fact]
    public async Task Secao_DeOutroCaderno_RetornaNotFoundENaoAltera()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);
        var outroCaderno = await CriarCadernoAsync(client, "Outro");
        var secao = await CriarSecaoAsync(client, caderno.Id, "Redes");

        var detalhe = await client.GetAsync(
            $"/api/cadernos/{outroCaderno.Id}/secoes/{secao.Id}");
        var atualizacao = await client.PutAsJsonAsync(
            $"/api/cadernos/{outroCaderno.Id}/secoes/{secao.Id}",
            new AtualizarSecaoCadernoRequest { Titulo = "Alterada" });
        var exclusao = await client.DeleteAsync(
            $"/api/cadernos/{outroCaderno.Id}/secoes/{secao.Id}");

        Assert.Equal(HttpStatusCode.NotFound, detalhe.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, atualizacao.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, exclusao.StatusCode);

        var original = await client.GetFromJsonAsync<SecaoCadernoResponse>(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}");

        Assert.NotNull(original);
        Assert.Equal("Redes", original.Titulo);
    }

    [Theory]
    [InlineData("A")]
    [InlineData("   ")]
    [InlineData("  A  ")]
    public async Task PostSecao_TituloInvalido_RetornaBadRequest(
        string titulo)
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes",
            new CriarSecaoCadernoRequest { Titulo = titulo });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Theory]
    [InlineData(2)]
    [InlineData(150)]
    public async Task PostSecao_TituloNosLimites_RetornaCreated(
        int tamanho)
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes",
            new CriarSecaoCadernoRequest
            {
                Titulo = $"  {new string('a', tamanho)}  "
            });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    }

    [Fact]
    public async Task PostSecao_TituloAcimaDoLimite_RetornaBadRequest()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes",
            new CriarSecaoCadernoRequest
            {
                Titulo = new string('a', 151)
            });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Theory]
    [InlineData("A")]
    [InlineData("   ")]
    public async Task PutSecao_TituloInvalido_RetornaBadRequest(
        string titulo)
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);
        var secao = await CriarSecaoAsync(client, caderno.Id, "Redes");

        var response = await client.PutAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}",
            new AtualizarSecaoCadernoRequest { Titulo = titulo });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task PutSecao_TituloAcimaDoLimite_RetornaBadRequest()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);
        var secao = await CriarSecaoAsync(client, caderno.Id, "Redes");

        var response = await client.PutAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}",
            new AtualizarSecaoCadernoRequest
            {
                Titulo = new string('a', 151)
            });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task PostSecao_TitulosDuplicados_SaoPermitidos()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);

        var primeira = await CriarSecaoAsync(client, caderno.Id, "Redes");
        var segunda = await CriarSecaoAsync(client, caderno.Id, "Redes");

        Assert.NotEqual(primeira.Id, segunda.Id);
    }

    [Theory]
    [InlineData(1, HttpStatusCode.BadRequest)]
    [InlineData(76, HttpStatusCode.Created)]
    [InlineData(150, HttpStatusCode.Created)]
    [InlineData(151, HttpStatusCode.BadRequest)]
    public async Task PostSecao_TituloComEmojis_ContaCaracteresUnicode(
        int quantidade,
        HttpStatusCode esperado)
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);

        var response = await client.PostAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes",
            new CriarSecaoCadernoRequest
            {
                Titulo = RepetirEmoji(quantidade)
            });

        Assert.Equal(esperado, response.StatusCode);
    }

    [Fact]
    public async Task Secao_TituloComCaractereNulo_RetornaBadRequest()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var client = factory.CreateClient();
        var caderno = await CriarCadernoAsync(client);
        var secao = await CriarSecaoAsync(client, caderno.Id, "Redes");

        var criacao = await client.PostAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes",
            new CriarSecaoCadernoRequest { Titulo = "Redes\0" });
        var atualizacao = await client.PutAsJsonAsync(
            $"/api/cadernos/{caderno.Id}/secoes/{secao.Id}",
            new AtualizarSecaoCadernoRequest { Titulo = "Re\0des" });

        Assert.Equal(HttpStatusCode.BadRequest, criacao.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, atualizacao.StatusCode);
    }

    private static string RepetirEmoji(int quantidade)
    {
        return string.Concat(
            Enumerable.Repeat("\U0001F600", quantidade));
    }

    private static async Task<DateTime> DefinirAtualizadoEmNoPassadoAsync(
        CustomWebApplicationFactory factory,
        int secaoId)
    {
        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider
            .GetRequiredService<AppDbContext>();
        var secao = await dbContext.SecoesCaderno
            .SingleAsync(secao => secao.Id == secaoId);
        var passado = secao.CriadoEm.AddDays(-1);
        secao.AtualizadoEm = passado;
        await dbContext.SaveChangesAsync();

        return passado;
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
        string titulo)
    {
        var response = await client.PostAsJsonAsync(
            $"/api/cadernos/{cadernoId}/secoes/{secaoId}/anotacoes",
            new CriarAnotacaoCadernoRequest
            {
                Titulo = titulo,
                ConteudoMarkdown = $"# {titulo}"
            });
        response.EnsureSuccessStatusCode();

        var anotacao = await response.Content
            .ReadFromJsonAsync<AnotacaoCadernoResponse>();
        Assert.NotNull(anotacao);

        return anotacao;
    }
}
