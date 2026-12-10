namespace CadernoAtlas.Api.Services.ConcursosExternos;

public sealed class VagalixOptions
{
    public const string SectionName = "Integracoes:Concursos";

    /// <summary>
    /// Deve permanecer desabilitado até a integração ser explicitamente ativada.
    /// </summary>
    public bool Enabled { get; init; }

    public string BaseAddress { get; init; } =
        "https://www.vagalix.com.br/";

    public int TimeoutSeconds { get; init; } = 20;
}
