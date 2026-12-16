using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Identity;

namespace CadernoAtlas.Api.Services;

/// <summary>
/// Provisiona a conta proprietária pela linha de comando, usando o
/// <see cref="UserManager{TUser}"/> do Identity. E-mail, senha e nome
/// opcional vêm de variáveis de ambiente da sessão; a senha nunca é
/// exibida nem registrada. Idempotente: se a conta já existe, nada é
/// alterado.
/// </summary>
public static class ProvisionamentoProprietario
{
    public const string VariavelEmail =
        "CADERNOATLAS_PROPRIETARIO_EMAIL";

    public const string VariavelSenha =
        "CADERNOATLAS_PROPRIETARIO_SENHA";

    public const string VariavelNome =
        "CADERNOATLAS_PROPRIETARIO_NOME";

    public static async Task<int> ExecutarAsync(IServiceProvider services)
    {
        var email = Environment.GetEnvironmentVariable(VariavelEmail);
        var senha = Environment.GetEnvironmentVariable(VariavelSenha);
        var nome = Environment.GetEnvironmentVariable(VariavelNome);

        if (string.IsNullOrWhiteSpace(email)
            || string.IsNullOrEmpty(senha))
        {
            Console.Error.WriteLine(
                $"Defina {VariavelEmail} e {VariavelSenha} na sessão antes de provisionar.");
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
                $"Conta proprietária já existe: {existente.Id}");
            return 0;
        }

        var usuario = new Usuario
        {
            UserName = email,
            Email = email,
            EmailConfirmed = true,
            Nome = string.IsNullOrWhiteSpace(nome)
                ? null
                : nome.Trim()
        };

        var resultado = await userManager.CreateAsync(usuario, senha);

        if (!resultado.Succeeded)
        {
            foreach (var erro in resultado.Errors)
            {
                Console.Error.WriteLine(
                    $"Falha ao provisionar: {erro.Description}");
            }

            return 1;
        }

        Console.WriteLine(
            $"Conta proprietária criada: {usuario.Id}");
        return 0;
    }
}
