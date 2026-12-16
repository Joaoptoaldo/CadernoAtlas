using Npgsql;

namespace CadernoAtlas.Api.Tests;

// Reconciliação usada pelos testes históricos de migration antes de
// avançar ao fechamento do E1.3: semeia um usuário no schema de
// teste e associa os registros antigos sem dono, como o script
// docs/backfill-usuarioid.sql faz no banco real.
internal static class BackfillTesteMigration
{
    public static async Task<Guid> ExecutarAsync(
        string schemaConnectionString)
    {
        var usuarioId = Guid.NewGuid();
        await using var conn = new NpgsqlConnection(schemaConnectionString);
        await conn.OpenAsync();

        await using (var cmd = conn.CreateCommand())
        {
            cmd.CommandText = """
                INSERT INTO "AspNetUsers"
                    ("Id", "UserName", "NormalizedUserName", "Email",
                     "NormalizedEmail", "EmailConfirmed",
                     "PhoneNumberConfirmed", "TwoFactorEnabled",
                     "LockoutEnabled", "AccessFailedCount")
                VALUES (@id, 'migration@cadernoatlas.local',
                        'MIGRATION@CADERNOATLAS.LOCAL',
                        'migration@cadernoatlas.local',
                        'MIGRATION@CADERNOATLAS.LOCAL', true,
                        false, false, true, 0)
                """;
            cmd.Parameters.AddWithValue("id", usuarioId);
            await cmd.ExecuteNonQueryAsync();
        }

        foreach (var tabela in new[]
        {
            "DemandasAcademicas", "SessoesEstudo",
            "DisponibilidadesEstudo", "Cadernos", "Concursos",
            "ConcursosOrigensExternas"
        })
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText =
                $"""UPDATE "{tabela}" SET "UsuarioId" = @id WHERE "UsuarioId" IS NULL""";
            cmd.Parameters.AddWithValue("id", usuarioId);
            await cmd.ExecuteNonQueryAsync();
        }

        return usuarioId;
    }
}
