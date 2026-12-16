using CadernoAtlas.Api.Contracts.AnotacoesCaderno;
using CadernoAtlas.Api.Contracts.SecoesCaderno;
using CadernoAtlas.Api.Controllers;
using CadernoAtlas.Api.Data;
using CadernoAtlas.Api.Models;
using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace CadernoAtlas.Api.Tests;

// Corrida determinística: um interceptor exclui o pai ou a própria
// entidade por outro contexto no instante do SaveChanges do
// controller, reproduzindo a exclusão concorrente entre a conferência
// e o salvamento. O esperado é 404, não 500.
public class ConcorrenciaSecoesAnotacoesCadernoTests
{
    [Fact]
    public async Task PostSecao_CadernoExcluidoDuranteSave_RetornaNotFound()
    {
        using var banco = await BancoDeTeste.CriarAsync();
        await using var contexto = banco.CriarContextoComInterceptor(
            () => banco.ExcluirCadernoAsync());
        var controller = Autenticar(
            new SecoesCadernoController(contexto), banco.UsuarioId);

        var resultado = await controller.Criar(
            banco.CadernoId,
            new CriarSecaoCadernoRequest { Titulo = "Redes" },
            CancellationToken.None);

        Assert.IsType<NotFoundResult>(resultado.Result);
    }

    [Fact]
    public async Task PostAnotacao_SecaoExcluidaDuranteSave_RetornaNotFound()
    {
        using var banco = await BancoDeTeste.CriarAsync();
        await using var contexto = banco.CriarContextoComInterceptor(
            () => banco.ExcluirSecaoAsync());
        var controller = Autenticar(
            new AnotacoesCadernoController(contexto), banco.UsuarioId);

        var resultado = await controller.Criar(
            banco.CadernoId,
            banco.SecaoId,
            new CriarAnotacaoCadernoRequest
            {
                Titulo = "TCP",
                ConteudoMarkdown = "# TCP"
            },
            CancellationToken.None);

        Assert.IsType<NotFoundResult>(resultado.Result);
    }

    [Fact]
    public async Task PutAnotacao_ExcluidaDuranteSave_RetornaNotFound()
    {
        using var banco = await BancoDeTeste.CriarAsync();
        await using var contexto = banco.CriarContextoComInterceptor(
            () => banco.ExcluirAnotacaoAsync());
        var controller = Autenticar(
            new AnotacoesCadernoController(contexto), banco.UsuarioId);

        var resultado = await controller.Atualizar(
            banco.CadernoId,
            banco.SecaoId,
            banco.AnotacaoId,
            new AtualizarAnotacaoCadernoRequest
            {
                Titulo = "TCP atualizado",
                ConteudoMarkdown = "# TCP atualizado"
            },
            CancellationToken.None);

        Assert.IsType<NotFoundResult>(resultado.Result);
    }

    [Fact]
    public async Task DeleteSecao_ExcluidaDuranteSave_RetornaNotFound()
    {
        using var banco = await BancoDeTeste.CriarAsync();
        await using var contexto = banco.CriarContextoComInterceptor(
            () => banco.ExcluirSecaoAsync());
        var controller = Autenticar(
            new SecoesCadernoController(contexto), banco.UsuarioId);

        var resultado = await controller.Excluir(
            banco.CadernoId,
            banco.SecaoId,
            CancellationToken.None);

        Assert.IsType<NotFoundResult>(resultado);
    }

    [Fact]
    public async Task PostSecao_FalhaSemExclusao_RelancaExcecao()
    {
        using var banco = await BancoDeTeste.CriarAsync();
        await using var contexto = banco.CriarContextoComInterceptor(
            () => throw new DbUpdateException("Falha simulada."));
        var controller = Autenticar(
            new SecoesCadernoController(contexto), banco.UsuarioId);

        // A cadeia continua existindo: o erro real não pode virar 404.
        await Assert.ThrowsAsync<DbUpdateException>(
            () => controller.Criar(
                banco.CadernoId,
                new CriarSecaoCadernoRequest { Titulo = "Redes" },
                CancellationToken.None));
    }

    // Os controllers extraem o proprietário da identidade
    // (E3.4); a instanciação direta precisa do mesmo
    // HttpContext.User do fluxo HTTP real.
    private static TController Autenticar<TController>(
        TController controller, Guid usuarioId)
        where TController : ControllerBase
    {
        controller.ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(
                    new ClaimsIdentity(
                        [new Claim(
                            ClaimTypes.NameIdentifier,
                            usuarioId.ToString())],
                        "Teste"))
            }
        };
        return controller;
    }

    private sealed class BancoDeTeste : IDisposable
    {
        private readonly SqliteConnection _conexao;

        private BancoDeTeste(SqliteConnection conexao)
        {
            _conexao = conexao;
        }

        public Guid UsuarioId { get; private set; }

        public int CadernoId { get; private set; }

        public int SecaoId { get; private set; }

        public int AnotacaoId { get; private set; }

        public static async Task<BancoDeTeste> CriarAsync()
        {
            var conexao = new SqliteConnection("Data Source=:memory:");
            await conexao.OpenAsync();

            var banco = new BancoDeTeste(conexao);

            await using var contexto = banco.CriarContexto();
            await contexto.Database.EnsureCreatedAsync();

            var usuario = new Usuario
            {
                UserName = "teste@cadernoatlas.local",
                Email = "teste@cadernoatlas.local",
                EmailConfirmed = true
            };
            contexto.Users.Add(usuario);
            await contexto.SaveChangesAsync();

            var caderno = new Caderno
            {
                UsuarioId = usuario.Id,
                Titulo = "Preparação"
            };
            var secao = new SecaoCaderno
            {
                Caderno = caderno,
                Titulo = "Redes"
            };
            var anotacao = new AnotacaoCaderno
            {
                SecaoCaderno = secao,
                Titulo = "TCP",
                ConteudoMarkdown = "# TCP"
            };

            contexto.Add(anotacao);
            await contexto.SaveChangesAsync();

            banco.UsuarioId = usuario.Id;
            banco.CadernoId = caderno.Id;
            banco.SecaoId = secao.Id;
            banco.AnotacaoId = anotacao.Id;

            return banco;
        }

        public AppDbContext CriarContextoComInterceptor(
            Func<Task> acaoDuranteSave)
        {
            var options = new DbContextOptionsBuilder<AppDbContext>()
                .UseSqlite(_conexao)
                .AddInterceptors(
                    new AcaoAntesDeSalvarInterceptor(acaoDuranteSave))
                .Options;

            return new AppDbContext(options);
        }

        public async Task ExcluirCadernoAsync()
        {
            await using var contexto = CriarContexto();
            var caderno = await contexto.Cadernos
                .SingleAsync(caderno => caderno.Id == CadernoId);
            contexto.Cadernos.Remove(caderno);
            await contexto.SaveChangesAsync();
        }

        public async Task ExcluirSecaoAsync()
        {
            await using var contexto = CriarContexto();
            var secao = await contexto.SecoesCaderno
                .SingleAsync(secao => secao.Id == SecaoId);
            contexto.SecoesCaderno.Remove(secao);
            await contexto.SaveChangesAsync();
        }

        public async Task ExcluirAnotacaoAsync()
        {
            await using var contexto = CriarContexto();
            var anotacao = await contexto.AnotacoesCaderno
                .SingleAsync(anotacao => anotacao.Id == AnotacaoId);
            contexto.AnotacoesCaderno.Remove(anotacao);
            await contexto.SaveChangesAsync();
        }

        public void Dispose()
        {
            _conexao.Dispose();
        }

        private AppDbContext CriarContexto()
        {
            var options = new DbContextOptionsBuilder<AppDbContext>()
                .UseSqlite(_conexao)
                .Options;

            return new AppDbContext(options);
        }
    }

    private sealed class AcaoAntesDeSalvarInterceptor
        : SaveChangesInterceptor
    {
        private readonly Func<Task> _acao;
        private bool _executada;

        public AcaoAntesDeSalvarInterceptor(Func<Task> acao)
        {
            _acao = acao;
        }

        public override async ValueTask<InterceptionResult<int>>
            SavingChangesAsync(
                DbContextEventData eventData,
                InterceptionResult<int> result,
                CancellationToken cancellationToken = default)
        {
            if (!_executada)
            {
                _executada = true;
                await _acao();
            }

            return await base.SavingChangesAsync(
                eventData,
                result,
                cancellationToken);
        }
    }
}
