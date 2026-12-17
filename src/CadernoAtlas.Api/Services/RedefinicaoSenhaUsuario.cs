using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Identity;

namespace CadernoAtlas.Api.Services;

/// <summary>
/// Recuperação administrativa de senha, pela linha de comando,
/// sem conhecer a senha atual: o token de redefinição é gerado e
/// consumido no mesmo processo, só no ramo administrativo — não
/// há e-mail nem endpoint, e o token nunca sai do processo nem é
/// registrado. Vale para qualquer conta, inclusive a
/// proprietária. A senha redefinida é temporária por
/// procedimento: a pessoa troca pela rota autenticada no
/// primeiro acesso. A redefinição limpa o bloqueio temporário e
/// o contador de tentativas, mas preserva a revogação
/// administrativa: recuperar a senha de uma conta revogada não a
/// reativa; só a restauração de acesso remove a revogação.
/// </summary>
public static class RedefinicaoSenhaUsuario
{
    public const string VariavelSenhaTemporariaNova =
        "CADERNOATLAS_USUARIO_SENHA_TEMPORARIA_NOVA";

    public static async Task<int> ExecutarAsync(
        IServiceProvider services)
    {
        var email = Environment.GetEnvironmentVariable(
            ProvisionamentoUsuario.VariavelEmail);
        var senhaNova = Environment.GetEnvironmentVariable(
            VariavelSenhaTemporariaNova);

        if (string.IsNullOrWhiteSpace(email)
            || string.IsNullOrEmpty(senhaNova))
        {
            Console.Error.WriteLine(
                $"Defina {ProvisionamentoUsuario.VariavelEmail} e "
                + $"{VariavelSenhaTemporariaNova} na sessão antes "
                + "de redefinir a senha.");
            return 1;
        }

        email = email.Trim();

        using var scope = services.CreateScope();
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();

        var usuario = await userManager.FindByEmailAsync(email);

        if (usuario is null)
        {
            Console.Error.WriteLine(
                "Conta não encontrada para o e-mail informado.");
            return 1;
        }

        var token = await userManager
            .GeneratePasswordResetTokenAsync(usuario);

        // Limpeza do bloqueio temporário preparada antes da
        // redefinição para ser persistida na mesma atualização
        // do usuário que grava o novo hash e o security stamp;
        // se a redefinição falhar (ex.: senha fraca), nada é
        // gravado. A revogação administrativa é preservada.
        if (!AcessoAdministrativoUsuario.EstaRevogado(usuario))
        {
            usuario.LockoutEnd = null;
        }

        usuario.AccessFailedCount = 0;

        var resultado = await userManager.ResetPasswordAsync(
            usuario, token, senhaNova);

        if (!resultado.Succeeded)
        {
            foreach (var erro in resultado.Errors)
            {
                Console.Error.WriteLine(
                    $"Falha ao redefinir a senha: {erro.Description}");
            }

            return 1;
        }

        Console.WriteLine(
            $"Senha redefinida administrativamente: {usuario.Id}");
        return 0;
    }
}
