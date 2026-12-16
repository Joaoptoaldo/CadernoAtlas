using System.Net;
using System.Net.Http.Json;
using CadernoAtlas.Api.Contracts.Auth;
using CadernoAtlas.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CadernoAtlas.Api.Tests;

// E3.0: infraestrutura de dois usuários para os testes de
// acesso cruzado das entregas E3.1-E3.5. Estes testes provam
// só que A e B existem, logam pelo fluxo real e criam registros
// como donos distintos; nenhum afirma isolamento (404 cruzado),
// que ainda não existe.
public sealed class InfraestruturaDoisUsuariosTests
{
    [Fact]
    public async Task SegundoUsuario_LoginReal_MeRetornaIdentidadeDistinta()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();
        using var clientA = factory.CreateClient();
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();

        var meA = await ObterMeAsync(clientA);
        var meB = await ObterMeAsync(clientB);

        Assert.Equal(factory.UsuarioIdTeste, meA.Id);
        Assert.Equal(CustomWebApplicationFactory.EmailTeste, meA.Email);
        Assert.Equal(factory.UsuarioIdSegundoTeste, meB.Id);
        Assert.Equal(
            CustomWebApplicationFactory.EmailSegundoTeste, meB.Email);
        Assert.NotEqual(meA.Id, meB.Id);
    }

    [Fact]
    public async Task CriarSegundoUsuario_ChamadoDuasVezes_MesmoGuid()
    {
        using var factory = new CustomWebApplicationFactory();
        await factory.InicializarBancoAsync();

        var primeiro = await factory.CriarSegundoUsuarioAsync();
        var segundo = await factory.CriarSegundoUsuarioAsync();

        Assert.Equal(primeiro, segundo);
        Assert.Equal(primeiro, factory.UsuarioIdSegundoTeste);
        Assert.NotEqual(Guid.Empty, primeiro);
        Assert.NotEqual(factory.UsuarioIdTeste, primeiro);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider
            .GetRequiredService<AppDbContext>();
        Assert.Equal(
            1,
            await db.Users.CountAsync(
                u => u.Email ==
                    CustomWebApplicationFactory.EmailSegundoTeste));

        // B cria registro e o proprietário gravado é o de B
        // (atribuição; isolamento é das entregas seguintes).
        using var clientB =
            await factory.CriarClienteSegundoUsuarioAsync();
        using var resposta = await clientB.PostAsJsonAsync(
            "/api/cadernos",
            new { titulo = "Caderno do segundo usuário" });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);

        var caderno = await db.Cadernos.SingleAsync();
        Assert.Equal(primeiro, caderno.UsuarioId);
    }

    // O handler de teste só dispara o login fora de /api/auth/;
    // uma leitura comum primeiro estabelece a sessão e o cookie
    // passa a acompanhar as requisições seguintes, como no
    // navegador.
    private static async Task<UsuarioResponse> ObterMeAsync(
        HttpClient client)
    {
        using var aquecimento = await client.GetAsync("/api/cadernos");
        Assert.Equal(HttpStatusCode.OK, aquecimento.StatusCode);

        var me = await client.GetFromJsonAsync<UsuarioResponse>(
            "/api/auth/me");
        Assert.NotNull(me);
        return me!;
    }
}

[Collection(PostgreSqlSessoesEstudoCollection.Nome)]
[Trait("Category", "PostgreSql")]
public sealed class PostgreSqlInfraestruturaDoisUsuariosTests(
    PostgreSqlSessoesEstudoFixture fixture)
{
    [Fact]
    public async Task SegundoUsuario_LoginReal_CriaRegistroComProprietarioB()
    {
        using var factory = new PostgreSqlWebApplicationFactory(
            fixture.ConnectionString);
        using var clientB = factory.CriarClienteSegundoUsuario();

        Assert.NotEqual(Guid.Empty, factory.UsuarioIdSegundoTeste);
        Assert.NotEqual(
            fixture.UsuarioIdTeste, factory.UsuarioIdSegundoTeste);

        // Banco compartilhado e persistente: título único e
        // asserção sobre o registro criado neste teste, nunca
        // sobre contagens globais.
        var titulo = $"Caderno B E3.0 {Guid.NewGuid():N}";
        using var resposta = await clientB.PostAsJsonAsync(
            "/api/cadernos",
            new { titulo });
        Assert.Equal(HttpStatusCode.Created, resposta.StatusCode);

        await using var db = fixture.CreateDbContext();
        var caderno = await db.Cadernos
            .SingleAsync(c => c.Titulo == titulo);
        Assert.Equal(factory.UsuarioIdSegundoTeste, caderno.UsuarioId);
    }
}
