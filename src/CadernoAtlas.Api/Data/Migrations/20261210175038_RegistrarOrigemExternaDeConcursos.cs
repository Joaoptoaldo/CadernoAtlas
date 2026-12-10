using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace CadernoAtlas.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class RegistrarOrigemExternaDeConcursos : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ConcursosOrigensExternas",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    ConcursoId = table.Column<int>(type: "integer", nullable: false),
                    CodigoFonte = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    IdentificadorExterno = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    NomeFonte = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    UrlFonte = table.Column<string>(type: "character varying(2048)", maxLength: 2048, nullable: true),
                    UrlOrigem = table.Column<string>(type: "character varying(2048)", maxLength: 2048, nullable: true),
                    UrlEditalOuPaginaOficial = table.Column<string>(type: "character varying(2048)", maxLength: 2048, nullable: true),
                    Licenca = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    UrlLicenca = table.Column<string>(type: "character varying(2048)", maxLength: 2048, nullable: true),
                    Atribuicao = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    DataReferenciaCatalogo = table.Column<DateOnly>(type: "date", nullable: true),
                    CatalogoAtualizadoEm = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    ImportadoEmUtc = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ConcursosOrigensExternas", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ConcursosOrigensExternas_Concursos_ConcursoId",
                        column: x => x.ConcursoId,
                        principalTable: "Concursos",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ConcursosOrigensExternas_CodigoFonte_IdentificadorExterno",
                table: "ConcursosOrigensExternas",
                columns: new[] { "CodigoFonte", "IdentificadorExterno" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ConcursosOrigensExternas_ConcursoId",
                table: "ConcursosOrigensExternas",
                column: "ConcursoId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ConcursosOrigensExternas");
        }
    }
}
