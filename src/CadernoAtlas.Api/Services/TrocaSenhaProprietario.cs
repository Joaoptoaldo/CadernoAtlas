using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Identity;

namespace CadernoAtlas.Api.Services;

/// <summary>
/// Troca a senha da conta proprietária pela linha de comando, usando
/// o <see cref="UserManager{TUser}"/> do Identity com validação da
/// senha atual (<see cref="UserManager{TUser}.ChangePasswordAsync"/>).
/// E-mail e senhas vêm de variáveis de ambiente da sessão; as senhas
/// nunca são exibidas nem registradas. Operação distinta do
/// provisionamento: aqui a conta precisa já existir.
/// </summary>
public static class TrocaSenhaProprietario
{
    public const string VariavelSenhaAtual =
        "CADERNOATLAS_PROPRIETARIO_SENHA_ATUAL";

    public const string VariavelSenhaNova =
        "CADERNOATLAS_PROPRIETARIO_SENHA_NOVA";

    /// <summary>
    /// Os dois modos administrativos são mutuamente exclusivos: com
    /// ambos ativos, a inicialização falha antes de acessar o banco.
    /// </summary>
    public static bool ModosConflitam(
        bool provisionar, bool trocarSenha) =>
        provisionar && trocarSenha;

    public static async Task<int> ExecutarAsync(IServiceProvider services)
    {
        var email = Environment.GetEnvironmentVariable(
            ProvisionamentoProprietario.VariavelEmail);
        var senhaAtual = Environment.GetEnvironmentVariable(
            VariavelSenhaAtual);
        var senhaNova = Environment.GetEnvironmentVariable(
            VariavelSenhaNova);

        if (string.IsNullOrWhiteSpace(email)
            || string.IsNullOrEmpty(senhaAtual)
            || string.IsNullOrEmpty(senhaNova))
        {
            Console.Error.WriteLine(
                $"Defina {ProvisionamentoProprietario.VariavelEmail}, "
                + $"{VariavelSenhaAtual} e {VariavelSenhaNova} "
                + "na sessão antes de trocar a senha.");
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
                "Conta proprietária não encontrada para o e-mail informado.");
            return 1;
        }

        // ChangePasswordAsync valida a senha atual, aplica a
        // política à nova e atualiza hash e security stamp. 
        // Em falha, nada é alterado
        var resultado = await userManager.ChangePasswordAsync(
            usuario, senhaAtual, senhaNova);

        if (!resultado.Succeeded)
        {
            foreach (var erro in resultado.Errors)
            {
                Console.Error.WriteLine(
                    $"Falha ao trocar a senha: {erro.Description}");
            }

            return 1;
        }

        Console.WriteLine(
            $"Senha da conta proprietária alterada: {usuario.Id}");
        return 0;
    }
}
