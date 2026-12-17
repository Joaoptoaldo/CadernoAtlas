using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Identity;

namespace CadernoAtlas.Api.Services;

/// <summary>
/// Provisiona administrativamente a conta de um usuário autorizado
/// pela linha de comando, usando o <see cref="UserManager{TUser}"/>
/// do Identity. E-mail, senha temporária e nome opcional vêm de
/// variáveis de ambiente da sessão; a senha nunca é exibida nem
/// registrada. Idempotente: se a conta já existe, nada é alterado.
/// O e-mail nasce não confirmado: o provisionamento não prova posse
/// do endereço, e a senha temporária deve ser trocada pela pessoa no
/// primeiro acesso (procedimento da janela de liberação, sem
/// bloqueio técnico automático nesta etapa). Operação distinta do
/// provisionamento da conta proprietária, cuja semântica não muda.
/// </summary>
public static class ProvisionamentoUsuario
{
    public const string VariavelEmail =
        "CADERNOATLAS_USUARIO_EMAIL";

    public const string VariavelSenhaTemporaria =
        "CADERNOATLAS_USUARIO_SENHA_TEMPORARIA";

    public const string VariavelNome =
        "CADERNOATLAS_USUARIO_NOME";

    /// <summary>
    /// Os modos administrativos são mutuamente exclusivos: com mais
    /// de um ativo, a inicialização falha antes de acessar o banco.
    /// </summary>
    public static bool ModosConflitam(
        bool provisionarProprietario,
        bool trocarSenhaProprietario,
        bool provisionarUsuario) =>
        (provisionarProprietario ? 1 : 0)
        + (trocarSenhaProprietario ? 1 : 0)
        + (provisionarUsuario ? 1 : 0) > 1;

    public static async Task<int> ExecutarAsync(IServiceProvider services)
    {
        var email = Environment.GetEnvironmentVariable(VariavelEmail);
        var senhaTemporaria = Environment.GetEnvironmentVariable(
            VariavelSenhaTemporaria);
        var nome = Environment.GetEnvironmentVariable(VariavelNome);

        if (string.IsNullOrWhiteSpace(email)
            || string.IsNullOrEmpty(senhaTemporaria))
        {
            Console.Error.WriteLine(
                $"Defina {VariavelEmail} e {VariavelSenhaTemporaria} "
                + "na sessão antes de provisionar o usuário.");
            return 1;
        }

        email = email.Trim();

        using var scope = services.CreateScope();
        var userManager = scope.ServiceProvider
            .GetRequiredService<UserManager<Usuario>>();

        var existente = await userManager.FindByEmailAsync(email);

        if (existente is not null)
        {
            Console.WriteLine(
                $"Conta de usuário já existe: {existente.Id}");
            return 0;
        }

        var usuario = new Usuario
        {
            UserName = email,
            Email = email,
            // Sem prova de posse do endereço: não registrar uma
            // confirmação que nunca aconteceu. O login não exige
            // e-mail confirmado nesta etapa.
            EmailConfirmed = false,
            Nome = string.IsNullOrWhiteSpace(nome)
                ? null
                : nome.Trim()
        };

        var resultado = await userManager.CreateAsync(
            usuario, senhaTemporaria);

        if (!resultado.Succeeded)
        {
            foreach (var erro in resultado.Errors)
            {
                Console.Error.WriteLine(
                    $"Falha ao provisionar o usuário: {erro.Description}");
            }

            return 1;
        }

        Console.WriteLine(
            $"Conta de usuário criada: {usuario.Id}");
        return 0;
    }
}
