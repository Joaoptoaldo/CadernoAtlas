using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Identity;

namespace CadernoAtlas.Api.Services;

/// <summary>
/// Revogação e restauração administrativas de acesso, pela linha
/// de comando. A revogação é representada por um valor reservado
/// de <see cref="IdentityUser{TKey}.LockoutEnd"/>: bloqueio
/// temporário por tentativas incorretas termina em minutos, mas
/// esse valor marca um estado persistente que só o comando de
/// restauração remove — em especial, a recuperação administrativa
/// de senha não desfaz uma revogação. Revogar também atualiza o
/// security stamp: login novo é impedido na hora, mas uma sessão
/// já aberta pode sobreviver até a próxima revalidação do cookie
/// (intervalo padrão de 30 minutos). Nenhum dado é excluído.
/// </summary>
public static class AcessoAdministrativoUsuario
{
    /// <summary>
    /// Valor reservado de <c>LockoutEnd</c> que representa a
    /// revogação administrativa. Qualquer valor igual ou posterior
    /// a ele é tratado como revogação, para a leitura não depender
    /// da precisão de ida e volta do banco.
    /// </summary>
    public static readonly DateTimeOffset LockoutEndRevogacao =
        new(9999, 1, 1, 0, 0, 0, TimeSpan.Zero);

    public static bool EstaRevogado(Usuario usuario) =>
        usuario.LockoutEnd is { } fim
        && fim >= LockoutEndRevogacao;

    public static Task<int> RevogarAsync(IServiceProvider services) =>
        ExecutarAsync(services, revogar: true);

    public static Task<int> RestaurarAsync(IServiceProvider services) =>
        ExecutarAsync(services, revogar: false);

    private static async Task<int> ExecutarAsync(
        IServiceProvider services, bool revogar)
    {
        var email = Environment.GetEnvironmentVariable(
            ProvisionamentoUsuario.VariavelEmail);

        if (string.IsNullOrWhiteSpace(email))
        {
            Console.Error.WriteLine(
                $"Defina {ProvisionamentoUsuario.VariavelEmail} "
                + "na sessão antes de "
                + (revogar ? "revogar" : "restaurar")
                + " o acesso.");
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

        if (revogar)
        {
            if (EstaRevogado(usuario))
            {
                Console.WriteLine(
                    $"Acesso já estava revogado: {usuario.Id}");
                return 0;
            }

            usuario.LockoutEnabled = true;
            usuario.LockoutEnd = LockoutEndRevogacao;

            // UpdateSecurityStampAsync persiste as alterações
            // acima na mesma atualização do usuário e derruba as
            // sessões existentes na próxima revalidação.
            var resultado = await userManager
                .UpdateSecurityStampAsync(usuario);

            if (!resultado.Succeeded)
            {
                foreach (var erro in resultado.Errors)
                {
                    Console.Error.WriteLine(
                        $"Falha ao revogar o acesso: {erro.Description}");
                }

                return 1;
            }

            Console.WriteLine($"Acesso revogado: {usuario.Id}");
            return 0;
        }

        if (usuario.LockoutEnd is null
            && usuario.AccessFailedCount == 0)
        {
            Console.WriteLine(
                $"Acesso já estava liberado: {usuario.Id}");
            return 0;
        }

        // Restaurar remove a revogação (e qualquer bloqueio
        // temporário) numa única atualização; não redefine a
        // senha — se a revogação foi por comprometimento, a volta
        // passa também pela redefinição administrativa.
        usuario.LockoutEnd = null;
        usuario.AccessFailedCount = 0;

        var restauracao = await userManager.UpdateAsync(usuario);

        if (!restauracao.Succeeded)
        {
            foreach (var erro in restauracao.Errors)
            {
                Console.Error.WriteLine(
                    $"Falha ao restaurar o acesso: {erro.Description}");
            }

            return 1;
        }

        Console.WriteLine($"Acesso restaurado: {usuario.Id}");
        return 0;
    }
}
