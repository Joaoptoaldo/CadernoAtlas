namespace CadernoAtlas.Api.Services;

/// <summary>
/// Armazena o hash fictício usado para igualar o custo de
/// verificação de senha nos caminhos de login sem verificação
/// real (D-RL-6). Singleton apenas de armazenamento: não recebe
/// o IPasswordHasher (scoped) no construtor; o hash é gerado na
/// inicialização da aplicação, dentro de um escopo explícito,
/// pelo hasher configurado; parâmetros sempre iguais aos dos
/// hashes reais, sem constante versionada que envelhece.
/// </summary>
public sealed class HashFicticioLogin
{
    private string? _hash;

    public string Hash => _hash
        ?? throw new InvalidOperationException(
            "Hash fictício de login não inicializado.");

    public void Inicializar(string hash)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(hash);

        // Inicialização única na subida; repetir com o mesmo
        // valor é inócuo, trocar depois de atender requisições
        // não é permitido.
        if (_hash is not null && _hash != hash)
        {
            throw new InvalidOperationException(
                "Hash fictício de login já inicializado.");
        }

        _hash = hash;
    }
}
