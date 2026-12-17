namespace CadernoAtlas.Api.Services;

/// <summary>
/// Validação centralizada de exclusividade dos modos
/// administrativos de linha de comando. São seis modos:
/// provisionar proprietário, trocar senha do proprietário,
/// provisionar usuário, redefinir senha de usuário, revogar
/// acesso e restaurar acesso. Com mais de um ativo, a
/// inicialização falha antes de acessar o banco.
/// </summary>
public static class ModosAdministrativos
{
    public static bool Conflitam(params bool[] modos) =>
        modos.Count(ativo => ativo) > 1;
}
