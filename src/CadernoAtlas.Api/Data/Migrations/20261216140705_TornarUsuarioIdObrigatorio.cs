using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CadernoAtlas.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class TornarUsuarioIdObrigatorio : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Pré-checagem (E1.3): nenhum registro pode ficar sem
            // proprietário. A migration falha sem apagar dados e
            // sem conhecer o Guid do dono; a reconciliação é do
            // script docs/backfill-usuarioid.sql, fora da migration.
            migrationBuilder.Sql(
                """
                DO $$
                DECLARE
                    tabela TEXT;
                    sem_dono INTEGER;
                BEGIN
                    FOREACH tabela IN ARRAY ARRAY[
                        'DemandasAcademicas',
                        'SessoesEstudo',
                        'DisponibilidadesEstudo',
                        'Cadernos',
                        'Concursos',
                        'ConcursosOrigensExternas']
                    LOOP
                        -- EXECUTE não altera FOUND; o resultado
                        -- precisa ir para uma variável via INTO.
                        EXECUTE format(
                            'SELECT 1 FROM %I WHERE "UsuarioId" IS NULL LIMIT 1',
                            tabela)
                        INTO sem_dono;
                        IF sem_dono IS NOT NULL THEN
                            RAISE EXCEPTION
                                'Tabela % ainda possui registros sem UsuarioId; execute o backfill antes desta migration.',
                                tabela;
                        END IF;
                    END LOOP;
                END;
                $$;
                """);

            migrationBuilder.DropForeignKey(
                name: "FK_ConcursosOrigensExternas_Concursos_ConcursoId",
                table: "ConcursosOrigensExternas");

            migrationBuilder.DropIndex(
                name: "IX_ConcursosOrigensExternas_CodigoFonte_IdentificadorExterno",
                table: "ConcursosOrigensExternas");

            migrationBuilder.DropIndex(
                name: "IX_ConcursosOrigensExternas_ConcursoId",
                table: "ConcursosOrigensExternas");

            migrationBuilder.DropIndex(
                name: "IX_ConcursosOrigensExternas_UsuarioId",
                table: "ConcursosOrigensExternas");

            migrationBuilder.DropIndex(
                name: "IX_Concursos_Id_UsuarioId",
                table: "Concursos");

            migrationBuilder.AlterColumn<Guid>(
                name: "UsuarioId",
                table: "SessoesEstudo",
                type: "uuid",
                nullable: false,
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);

            migrationBuilder.AlterColumn<Guid>(
                name: "UsuarioId",
                table: "DisponibilidadesEstudo",
                type: "uuid",
                nullable: false,
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);

            migrationBuilder.AlterColumn<Guid>(
                name: "UsuarioId",
                table: "DemandasAcademicas",
                type: "uuid",
                nullable: false,
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);

            migrationBuilder.AlterColumn<Guid>(
                name: "UsuarioId",
                table: "ConcursosOrigensExternas",
                type: "uuid",
                nullable: false,
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);

            migrationBuilder.AlterColumn<Guid>(
                name: "UsuarioId",
                table: "Concursos",
                type: "uuid",
                nullable: false,
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);

            migrationBuilder.AlterColumn<Guid>(
                name: "UsuarioId",
                table: "Cadernos",
                type: "uuid",
                nullable: false,
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);

            migrationBuilder.AddUniqueConstraint(
                name: "AK_Concursos_Id_UsuarioId",
                table: "Concursos",
                columns: new[] { "Id", "UsuarioId" });

            migrationBuilder.CreateIndex(
                name: "IX_ConcursosOrigensExternas_ConcursoId_UsuarioId",
                table: "ConcursosOrigensExternas",
                columns: new[] { "ConcursoId", "UsuarioId" });

            migrationBuilder.CreateIndex(
                name: "IX_OrigensExternas_UsuarioId_CodigoFonte_Identificador",
                table: "ConcursosOrigensExternas",
                columns: new[] { "UsuarioId", "CodigoFonte", "IdentificadorExterno" },
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_ConcursosOrigensExternas_Concursos_ConcursoId_UsuarioId",
                table: "ConcursosOrigensExternas",
                columns: new[] { "ConcursoId", "UsuarioId" },
                principalTable: "Concursos",
                principalColumns: new[] { "Id", "UsuarioId" },
                onDelete: ReferentialAction.Cascade);

            // Sobreposição de sessões passa a ser por usuário:
            // mesmo dono e intervalos sobrepostos rejeita; donos
            // diferentes no mesmo horário permite. Nome mantido
            // para o helper ErrosPostgreSql não mudar.
            migrationBuilder.Sql(
                "CREATE EXTENSION IF NOT EXISTS btree_gist;");

            migrationBuilder.Sql(
                "LOCK TABLE \"SessoesEstudo\" IN SHARE ROW EXCLUSIVE MODE;");

            migrationBuilder.Sql(
                """
                DO $$
                BEGIN
                    IF EXISTS (
                        SELECT 1
                        FROM "SessoesEstudo" AS primeira
                        INNER JOIN "SessoesEstudo" AS segunda
                            ON primeira."Id" < segunda."Id"
                            AND primeira."UsuarioId" = segunda."UsuarioId"
                        WHERE primeira."Situacao" IN ('Planejada', 'EmAndamento')
                            AND segunda."Situacao" IN ('Planejada', 'EmAndamento')
                            AND tsrange(
                                primeira."DataPlanejada" + primeira."HoraInicioPlanejada",
                                primeira."DataPlanejada" + primeira."HoraInicioPlanejada"
                                    + primeira."DuracaoPlanejadaMinutos" * INTERVAL '1 minute',
                                '[)')
                                && tsrange(
                                    segunda."DataPlanejada" + segunda."HoraInicioPlanejada",
                                    segunda."DataPlanejada" + segunda."HoraInicioPlanejada"
                                        + segunda."DuracaoPlanejadaMinutos" * INTERVAL '1 minute',
                                    '[)')
                        LIMIT 1
                    ) THEN
                        RAISE EXCEPTION
                            'Não é possível criar a constraint: existem sessões ativas sobrepostas do mesmo usuário em SessoesEstudo.';
                    END IF;
                END;
                $$;
                """);

            migrationBuilder.Sql(
                """
                ALTER TABLE "SessoesEstudo"
                DROP CONSTRAINT "EX_SessoesEstudo_SemSobreposicaoAtiva",
                ADD CONSTRAINT "EX_SessoesEstudo_SemSobreposicaoAtiva"
                EXCLUDE USING gist (
                    "UsuarioId" WITH =,
                    (
                        tsrange(
                            "DataPlanejada" + "HoraInicioPlanejada",
                            "DataPlanejada" + "HoraInicioPlanejada"
                                + "DuracaoPlanejadaMinutos" * INTERVAL '1 minute',
                            '[)'
                        )
                    ) WITH &&
                )
                WHERE ("Situacao" IN ('Planejada', 'EmAndamento'));
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Volta às regras globais antigas (constraint de
            // sobreposição e índice único de origem). O downgrade
            // não é garantido depois que dados multiusuário forem
            // criados: se houver sessões ativas sobrepostas de
            // usuários diferentes ou a mesma origem importada por
            // dois usuários, a recriação falha e o Down não
            // prossegue, sem apagar dados.
            migrationBuilder.Sql(
                "LOCK TABLE \"SessoesEstudo\" IN SHARE ROW EXCLUSIVE MODE;");

            migrationBuilder.Sql(
                """
                ALTER TABLE "SessoesEstudo"
                DROP CONSTRAINT "EX_SessoesEstudo_SemSobreposicaoAtiva",
                ADD CONSTRAINT "EX_SessoesEstudo_SemSobreposicaoAtiva"
                EXCLUDE USING gist (
                    (
                        tsrange(
                            "DataPlanejada" + "HoraInicioPlanejada",
                            "DataPlanejada" + "HoraInicioPlanejada"
                                + "DuracaoPlanejadaMinutos" * INTERVAL '1 minute',
                            '[)'
                        )
                    ) WITH &&
                )
                WHERE ("Situacao" IN ('Planejada', 'EmAndamento'));
                """);

            migrationBuilder.DropForeignKey(
                name: "FK_ConcursosOrigensExternas_Concursos_ConcursoId_UsuarioId",
                table: "ConcursosOrigensExternas");

            migrationBuilder.DropIndex(
                name: "IX_ConcursosOrigensExternas_ConcursoId_UsuarioId",
                table: "ConcursosOrigensExternas");

            migrationBuilder.DropIndex(
                name: "IX_OrigensExternas_UsuarioId_CodigoFonte_Identificador",
                table: "ConcursosOrigensExternas");

            migrationBuilder.DropUniqueConstraint(
                name: "AK_Concursos_Id_UsuarioId",
                table: "Concursos");

            migrationBuilder.AlterColumn<Guid>(
                name: "UsuarioId",
                table: "SessoesEstudo",
                type: "uuid",
                nullable: true,
                oldClrType: typeof(Guid),
                oldType: "uuid");

            migrationBuilder.AlterColumn<Guid>(
                name: "UsuarioId",
                table: "DisponibilidadesEstudo",
                type: "uuid",
                nullable: true,
                oldClrType: typeof(Guid),
                oldType: "uuid");

            migrationBuilder.AlterColumn<Guid>(
                name: "UsuarioId",
                table: "DemandasAcademicas",
                type: "uuid",
                nullable: true,
                oldClrType: typeof(Guid),
                oldType: "uuid");

            migrationBuilder.AlterColumn<Guid>(
                name: "UsuarioId",
                table: "ConcursosOrigensExternas",
                type: "uuid",
                nullable: true,
                oldClrType: typeof(Guid),
                oldType: "uuid");

            migrationBuilder.AlterColumn<Guid>(
                name: "UsuarioId",
                table: "Concursos",
                type: "uuid",
                nullable: true,
                oldClrType: typeof(Guid),
                oldType: "uuid");

            migrationBuilder.AlterColumn<Guid>(
                name: "UsuarioId",
                table: "Cadernos",
                type: "uuid",
                nullable: true,
                oldClrType: typeof(Guid),
                oldType: "uuid");

            migrationBuilder.CreateIndex(
                name: "IX_ConcursosOrigensExternas_CodigoFonte_IdentificadorExterno",
                table: "ConcursosOrigensExternas",
                columns: new[] { "CodigoFonte", "IdentificadorExterno" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ConcursosOrigensExternas_ConcursoId",
                table: "ConcursosOrigensExternas",
                column: "ConcursoId");

            migrationBuilder.CreateIndex(
                name: "IX_ConcursosOrigensExternas_UsuarioId",
                table: "ConcursosOrigensExternas",
                column: "UsuarioId");

            migrationBuilder.CreateIndex(
                name: "IX_Concursos_Id_UsuarioId",
                table: "Concursos",
                columns: new[] { "Id", "UsuarioId" },
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_ConcursosOrigensExternas_Concursos_ConcursoId",
                table: "ConcursosOrigensExternas",
                column: "ConcursoId",
                principalTable: "Concursos",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);
        }
    }
}
