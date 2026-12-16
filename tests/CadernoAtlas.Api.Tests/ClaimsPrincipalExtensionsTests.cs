using System.Security.Claims;
using CadernoAtlas.Api.Extensions;

namespace CadernoAtlas.Api.Tests;

public sealed class ClaimsPrincipalExtensionsTests
{
    [Fact]
    public void ObterUsuarioId_AutenticadoComGuidValido_RetornaGuid()
    {
        var esperado = Guid.NewGuid();
        var usuario = CriarUsuario(esperado.ToString(), autenticado: true);

        Assert.Equal(esperado, usuario.ObterUsuarioId());
    }

    [Fact]
    public void ObterUsuarioId_NaoAutenticado_LancaExcecao()
    {
        var usuario = CriarUsuario(Guid.NewGuid().ToString(), autenticado: false);

        var excecao = Assert.Throws<InvalidOperationException>(
            () => usuario.ObterUsuarioId());
        Assert.Equal(
            "A operação exige um usuário autenticado.",
            excecao.Message);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("nao-e-guid")]
    [InlineData("00000000-0000-0000-0000-000000000000")]
    public void ObterUsuarioId_AutenticadoSemGuidValido_LancaExcecao(
        string? valor)
    {
        var usuario = CriarUsuario(valor, autenticado: true);

        var excecao = Assert.Throws<InvalidOperationException>(
            () => usuario.ObterUsuarioId());
        Assert.Equal(
            "A identidade autenticada não possui um UsuarioId válido.",
            excecao.Message);
    }

    private static ClaimsPrincipal CriarUsuario(
        string? identificador,
        bool autenticado)
    {
        var claims = identificador is null
            ? Array.Empty<Claim>()
            : [new Claim(ClaimTypes.NameIdentifier, identificador)];

        // Sem tipo de autenticação, IsAuthenticated é false.
        return new ClaimsPrincipal(
            new ClaimsIdentity(claims, autenticado ? "Teste" : null));
    }
}
