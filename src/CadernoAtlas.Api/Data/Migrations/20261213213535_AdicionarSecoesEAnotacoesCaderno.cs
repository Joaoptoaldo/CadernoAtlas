using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace CadernoAtlas.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AdicionarSecoesEAnotacoesCaderno : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "SecoesCaderno",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    CadernoId = table.Column<int>(type: "integer", nullable: false),
                    Titulo = table.Column<string>(type: "character varying(150)", maxLength: 150, nullable: false),
                    CriadoEm = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    AtualizadoEm = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SecoesCaderno", x => x.Id);
                    table.ForeignKey(
                        name: "FK_SecoesCaderno_Cadernos_CadernoId",
                        column: x => x.CadernoId,
                        principalTable: "Cadernos",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "AnotacoesCaderno",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    SecaoCadernoId = table.Column<int>(type: "integer", nullable: false),
                    Titulo = table.Column<string>(type: "character varying(150)", maxLength: 150, nullable: false),
                    ConteudoMarkdown = table.Column<string>(type: "character varying(50000)", maxLength: 50000, nullable: false),
                    CriadoEm = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    AtualizadoEm = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_AnotacoesCaderno", x => x.Id);
                    table.ForeignKey(
                        name: "FK_AnotacoesCaderno_SecoesCaderno_SecaoCadernoId",
                        column: x => x.SecaoCadernoId,
                        principalTable: "SecoesCaderno",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_AnotacoesCaderno_SecaoCadernoId_AtualizadoEm",
                table: "AnotacoesCaderno",
                columns: new[] { "SecaoCadernoId", "AtualizadoEm" });

            migrationBuilder.CreateIndex(
                name: "IX_SecoesCaderno_CadernoId_Titulo",
                table: "SecoesCaderno",
                columns: new[] { "CadernoId", "Titulo" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "AnotacoesCaderno");

            migrationBuilder.DropTable(
                name: "SecoesCaderno");
        }
    }
}
