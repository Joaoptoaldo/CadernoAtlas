using CadernoAtlas.Api.Services;

namespace CadernoAtlas.Api.Tests;

public sealed class ModosAdministrativosTests
{
    // Matriz final dos seis modos administrativos: 64 combinações,
    // conflito somente com mais de um ativo.
    public static IEnumerable<object[]> Combinacoes()
    {
        for (var mascara = 0; mascara < 64; mascara++)
        {
            var modos = Enumerable.Range(0, 6)
                .Select(bit => (mascara & (1 << bit)) != 0)
                .ToArray();
            yield return [modos, modos.Count(ativo => ativo) > 1];
        }
    }

    [Theory]
    [MemberData(nameof(Combinacoes))]
    public void Conflitam_MaisDeUmAtivo_Conflita(
        bool[] modos, bool esperado)
    {
        Assert.Equal(esperado, ModosAdministrativos.Conflitam(modos));
    }
}
