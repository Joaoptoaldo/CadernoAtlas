using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CadernoAtlas.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AdicionarUsuarioIdAnulavel : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "UsuarioId",
                table: "SessoesEstudo",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "UsuarioId",
                table: "DisponibilidadesEstudo",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "UsuarioId",
                table: "DemandasAcademicas",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "UsuarioId",
                table: "ConcursosOrigensExternas",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "UsuarioId",
                table: "Concursos",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "UsuarioId",
                table: "Cadernos",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_SessoesEstudo_UsuarioId",
                table: "SessoesEstudo",
                column: "UsuarioId");

            migrationBuilder.CreateIndex(
                name: "IX_DisponibilidadesEstudo_UsuarioId",
                table: "DisponibilidadesEstudo",
                column: "UsuarioId");

            migrationBuilder.CreateIndex(
                name: "IX_DemandasAcademicas_UsuarioId",
                table: "DemandasAcademicas",
                column: "UsuarioId");

            migrationBuilder.CreateIndex(
                name: "IX_ConcursosOrigensExternas_UsuarioId",
                table: "ConcursosOrigensExternas",
                column: "UsuarioId");

            migrationBuilder.CreateIndex(
                name: "IX_Concursos_Id_UsuarioId",
                table: "Concursos",
                columns: new[] { "Id", "UsuarioId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Concursos_UsuarioId",
                table: "Concursos",
                column: "UsuarioId");

            migrationBuilder.CreateIndex(
                name: "IX_Cadernos_UsuarioId",
                table: "Cadernos",
                column: "UsuarioId");

            migrationBuilder.AddForeignKey(
                name: "FK_Cadernos_AspNetUsers_UsuarioId",
                table: "Cadernos",
                column: "UsuarioId",
                principalTable: "AspNetUsers",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_Concursos_AspNetUsers_UsuarioId",
                table: "Concursos",
                column: "UsuarioId",
                principalTable: "AspNetUsers",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_ConcursosOrigensExternas_AspNetUsers_UsuarioId",
                table: "ConcursosOrigensExternas",
                column: "UsuarioId",
                principalTable: "AspNetUsers",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_DemandasAcademicas_AspNetUsers_UsuarioId",
                table: "DemandasAcademicas",
                column: "UsuarioId",
                principalTable: "AspNetUsers",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_DisponibilidadesEstudo_AspNetUsers_UsuarioId",
                table: "DisponibilidadesEstudo",
                column: "UsuarioId",
                principalTable: "AspNetUsers",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_SessoesEstudo_AspNetUsers_UsuarioId",
                table: "SessoesEstudo",
                column: "UsuarioId",
                principalTable: "AspNetUsers",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Cadernos_AspNetUsers_UsuarioId",
                table: "Cadernos");

            migrationBuilder.DropForeignKey(
                name: "FK_Concursos_AspNetUsers_UsuarioId",
                table: "Concursos");

            migrationBuilder.DropForeignKey(
                name: "FK_ConcursosOrigensExternas_AspNetUsers_UsuarioId",
                table: "ConcursosOrigensExternas");

            migrationBuilder.DropForeignKey(
                name: "FK_DemandasAcademicas_AspNetUsers_UsuarioId",
                table: "DemandasAcademicas");

            migrationBuilder.DropForeignKey(
                name: "FK_DisponibilidadesEstudo_AspNetUsers_UsuarioId",
                table: "DisponibilidadesEstudo");

            migrationBuilder.DropForeignKey(
                name: "FK_SessoesEstudo_AspNetUsers_UsuarioId",
                table: "SessoesEstudo");

            migrationBuilder.DropIndex(
                name: "IX_SessoesEstudo_UsuarioId",
                table: "SessoesEstudo");

            migrationBuilder.DropIndex(
                name: "IX_DisponibilidadesEstudo_UsuarioId",
                table: "DisponibilidadesEstudo");

            migrationBuilder.DropIndex(
                name: "IX_DemandasAcademicas_UsuarioId",
                table: "DemandasAcademicas");

            migrationBuilder.DropIndex(
                name: "IX_ConcursosOrigensExternas_UsuarioId",
                table: "ConcursosOrigensExternas");

            migrationBuilder.DropIndex(
                name: "IX_Concursos_Id_UsuarioId",
                table: "Concursos");

            migrationBuilder.DropIndex(
                name: "IX_Concursos_UsuarioId",
                table: "Concursos");

            migrationBuilder.DropIndex(
                name: "IX_Cadernos_UsuarioId",
                table: "Cadernos");

            migrationBuilder.DropColumn(
                name: "UsuarioId",
                table: "SessoesEstudo");

            migrationBuilder.DropColumn(
                name: "UsuarioId",
                table: "DisponibilidadesEstudo");

            migrationBuilder.DropColumn(
                name: "UsuarioId",
                table: "DemandasAcademicas");

            migrationBuilder.DropColumn(
                name: "UsuarioId",
                table: "ConcursosOrigensExternas");

            migrationBuilder.DropColumn(
                name: "UsuarioId",
                table: "Concursos");

            migrationBuilder.DropColumn(
                name: "UsuarioId",
                table: "Cadernos");
        }
    }
}
