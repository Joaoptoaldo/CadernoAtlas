using CadernoAtlas.Api.Models;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace CadernoAtlas.Api.Data;

public class AppDbContext : IdentityUserContext<Usuario, Guid>
{
    public AppDbContext(DbContextOptions<AppDbContext> options)
        : base(options)
    {
    }

    public DbSet<ConcursoOrigemExterna> ConcursosOrigensExternas => Set<ConcursoOrigemExterna>();

    public DbSet<DisponibilidadeEstudo> DisponibilidadesEstudo => Set<DisponibilidadeEstudo>();

    public DbSet<SessaoEstudo> SessoesEstudo => Set<SessaoEstudo>();

    public DbSet<DemandaAcademica> DemandasAcademicas => Set<DemandaAcademica>();

    public DbSet<TarefaDemanda> TarefasDemanda => Set<TarefaDemanda>();

    public DbSet<Caderno> Cadernos => Set<Caderno>();

    public DbSet<SecaoCaderno> SecoesCaderno => Set<SecaoCaderno>();

    public DbSet<AnotacaoCaderno> AnotacoesCaderno => Set<AnotacaoCaderno>();

    public DbSet<Concurso> Concursos => Set<Concurso>();

    public DbSet<DisciplinaEdital> DisciplinasEdital => Set<DisciplinaEdital>();

    public DbSet<TopicoEdital> TopicosEdital => Set<TopicoEdital>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<Usuario>(entity =>
        {
            entity.Property(x => x.Nome)
                .HasMaxLength(150);

            entity.HasIndex(x => x.NormalizedEmail)
                .HasDatabaseName("EmailIndex")
                .IsUnique();
        });

        modelBuilder.Entity<ConcursoOrigemExterna>(entity =>
        {
            entity.ToTable("ConcursosOrigensExternas");

            entity.Property(x => x.CodigoFonte)
                .HasMaxLength(50)
                .IsRequired();

            entity.Property(x => x.IdentificadorExterno)
                .HasMaxLength(200)
                .IsRequired();

            entity.Property(x => x.NomeFonte)
                .HasMaxLength(120)
                .IsRequired();

            entity.Property(x => x.UrlFonte)
                .HasMaxLength(2048);

            entity.Property(x => x.UrlOrigem)
                .HasMaxLength(2048);

            entity.Property(x => x.UrlEditalOuPaginaOficial)
                .HasMaxLength(2048);

            entity.Property(x => x.Licenca)
                .HasMaxLength(100)
                .IsRequired();

            entity.Property(x => x.UrlLicenca)
                .HasMaxLength(2048);

            entity.Property(x => x.Atribuicao)
                .HasMaxLength(500)
                .IsRequired();

            // FK composta: a origem só pode apontar para concurso
            // do mesmo proprietário (E1.3).
            entity.HasOne(x => x.Concurso)
                .WithMany(x => x.OrigensExternas)
                .HasForeignKey(x => new
                {
                    x.ConcursoId,
                    x.UsuarioId
                })
                .HasPrincipalKey(x => new
                {
                    x.Id,
                    x.UsuarioId
                })
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasIndex(x => new
                {
                    x.UsuarioId,
                    x.CodigoFonte,
                    x.IdentificadorExterno
                })
                .IsUnique()
                .HasDatabaseName(
                    "IX_OrigensExternas_UsuarioId_CodigoFonte_Identificador");
        });

        modelBuilder.Entity<DemandaAcademica>(entity =>
        {
            entity.ToTable(t => t.HasCheckConstraint(
                "CK_DemandasAcademicas_EsforcoPositivo",
                "\"EsforcoEstimadoMinutos\" IS NULL OR \"EsforcoEstimadoMinutos\" > 0"));

            entity.Property(x => x.Titulo)
                .HasMaxLength(150)
                .IsRequired();

            entity.Property(x => x.Descricao)
                .HasMaxLength(1000);

            entity.Property(x => x.Tipo)
                .HasConversion<string>()
                .HasMaxLength(30)
                .IsRequired();

            entity.Property(x => x.Importancia)
                .HasConversion<string>()
                .HasMaxLength(20)
                .IsRequired();

            entity.Property(x => x.Situacao)
                .HasConversion<string>()
                .HasMaxLength(20)
                .IsRequired();

            entity.HasIndex(x => new { x.Situacao, x.Prazo });
        });

        modelBuilder.Entity<TarefaDemanda>(entity =>
        {
            entity.ToTable(t =>
            {
                t.HasCheckConstraint(
                    "CK_TarefasDemanda_OrdemNaoNegativa",
                    "\"Ordem\" >= 0");

                t.HasCheckConstraint(
                    "CK_TarefasDemanda_EsforcoNaoNegativo",
                    "\"EsforcoEstimadoMinutos\" IS NULL OR \"EsforcoEstimadoMinutos\" > 0");
            });

            entity.Property(x => x.Titulo)
                .HasMaxLength(150)
                .IsRequired();

            entity.Property(x => x.Descricao)
                .HasMaxLength(1000);

            entity.Property(x => x.Situacao)
                .HasConversion<string>()
                .HasMaxLength(20)
                .IsRequired();

            entity.HasOne(x => x.DemandaAcademica)
                .WithMany(x => x.Tarefas)
                .HasForeignKey(x => x.DemandaAcademicaId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasIndex(x => new
            {
                x.DemandaAcademicaId,
                x.Ordem
            });
        });

        modelBuilder.Entity<SessaoEstudo>(entity =>
        {
            entity.ToTable(t =>
            {
                t.HasCheckConstraint(
                    "CK_SessoesEstudo_DuracaoPlanejadaPositiva",
                    "\"DuracaoPlanejadaMinutos\" > 0");

                t.HasCheckConstraint(
                    "CK_SessoesEstudo_DuracaoRealNaoNegativa",
                    "\"DuracaoRealMinutos\" IS NULL OR \"DuracaoRealMinutos\" >= 0");

                t.HasCheckConstraint(
                    "CK_SessoesEstudo_VinculoUnico",
                    "\"DemandaAcademicaId\" IS NULL OR \"TarefaDemandaId\" IS NULL");
            });

            entity.Property(x => x.Titulo)
                .HasMaxLength(150)
                .IsRequired();

            entity.Property(x => x.Observacoes)
                .HasMaxLength(1000);

            entity.Property(x => x.Situacao)
                .HasConversion<string>()
                .HasMaxLength(20)
                .IsRequired();

            entity.HasOne(x => x.DemandaAcademica)
                .WithMany()
                .HasForeignKey(x => x.DemandaAcademicaId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasOne(x => x.TarefaDemanda)
                .WithMany()
                .HasForeignKey(x => x.TarefaDemandaId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasIndex(x => new
            {
                x.DataPlanejada,
                x.HoraInicioPlanejada
            });
        });

        modelBuilder.Entity<DisponibilidadeEstudo>(entity =>
        {
            entity.ToTable(t => t.HasCheckConstraint(
                "CK_DisponibilidadesEstudo_HoraFimPosteriorInicio",
                "\"HoraFim\" > \"HoraInicio\""));

            entity.HasIndex(x => new
            {
                x.Data,
                x.HoraInicio
            });
        });

        modelBuilder.Entity<Caderno>(entity =>
        {
            entity.Property(x => x.Titulo)
                .HasMaxLength(150)
                .IsRequired();

            entity.Property(x => x.Descricao)
                .HasMaxLength(1000);
        });

        modelBuilder.Entity<SecaoCaderno>(entity =>
        {
            entity.Property(x => x.Titulo)
                .HasMaxLength(150)
                .IsRequired();

            entity.HasOne(x => x.Caderno)
                .WithMany(x => x.Secoes)
                .HasForeignKey(x => x.CadernoId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasIndex(x => new { x.CadernoId, x.Titulo });
        });

        modelBuilder.Entity<AnotacaoCaderno>(entity =>
        {
            entity.Property(x => x.Titulo)
                .HasMaxLength(150)
                .IsRequired();

            entity.Property(x => x.ConteudoMarkdown)
                .HasMaxLength(50000)
                .IsRequired();

            entity.HasOne(x => x.SecaoCaderno)
                .WithMany(x => x.Anotacoes)
                .HasForeignKey(x => x.SecaoCadernoId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasIndex(x => new
            {
                x.SecaoCadernoId,
                x.AtualizadoEm
            });
        });

        modelBuilder.Entity<Concurso>(entity =>
        {
            entity.Property(x => x.Nome)
                .HasMaxLength(150)
                .IsRequired();

            entity.Property(x => x.Orgao)
                .HasMaxLength(150)
                .IsRequired();

            entity.Property(x => x.Banca)
                .HasMaxLength(100);

            entity.Property(x => x.NumeroEdital)
                .HasMaxLength(50);
        });

        modelBuilder.Entity<DisciplinaEdital>(entity =>
        {
            entity.Property(x => x.Nome)
                .HasMaxLength(120)
                .IsRequired();

            entity.HasOne(x => x.Concurso)
                .WithMany(x => x.Disciplinas)
                .HasForeignKey(x => x.ConcursoId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasIndex(x => new { x.ConcursoId, x.Ordem });
        });

        modelBuilder.Entity<TopicoEdital>(entity =>
        {
            entity.Property(x => x.Descricao)
                .HasMaxLength(500)
                .IsRequired();

            entity.Property(x => x.Status)
                .HasConversion<string>()
                .HasMaxLength(20)
                .IsRequired();

            entity.HasOne(x => x.DisciplinaEdital)
                .WithMany(x => x.Topicos)
                .HasForeignKey(x => x.DisciplinaEditalId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(x => x.TopicoPai)
                .WithMany(x => x.Subtopicos)
                .HasForeignKey(x => x.TopicoPaiId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasIndex(x => new
            {
                x.DisciplinaEditalId,
                x.Ordem
            });
        });
        // Propriedade dos registros (E1.3): UsuarioId obrigatório
        // nas raízes; exclusão de usuário não apaga dados.
        modelBuilder.Entity<DemandaAcademica>(entity =>
        {
            entity.HasOne(x => x.Usuario)
                .WithMany()
                .HasForeignKey(x => x.UsuarioId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasIndex(x => x.UsuarioId);
        });

        modelBuilder.Entity<SessaoEstudo>(entity =>
        {
            entity.HasOne(x => x.Usuario)
                .WithMany()
                .HasForeignKey(x => x.UsuarioId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasIndex(x => x.UsuarioId);
        });

        modelBuilder.Entity<DisponibilidadeEstudo>(entity =>
        {
            entity.HasOne(x => x.Usuario)
                .WithMany()
                .HasForeignKey(x => x.UsuarioId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasIndex(x => x.UsuarioId);
        });

        modelBuilder.Entity<Caderno>(entity =>
        {
            entity.HasOne(x => x.Usuario)
                .WithMany()
                .HasForeignKey(x => x.UsuarioId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasIndex(x => x.UsuarioId);
        });

        modelBuilder.Entity<Concurso>(entity =>
        {
            entity.HasOne(x => x.Usuario)
                .WithMany()
                .HasForeignKey(x => x.UsuarioId)
                .OnDelete(DeleteBehavior.Restrict);
            entity.HasIndex(x => x.UsuarioId);

            // Chave alternativa alvo da FK composta da origem.
            entity.HasAlternateKey(x => new { x.Id, x.UsuarioId });
        });

        modelBuilder.Entity<ConcursoOrigemExterna>(entity =>
        {
            entity.HasOne(x => x.Usuario)
                .WithMany()
                .HasForeignKey(x => x.UsuarioId)
                .OnDelete(DeleteBehavior.Restrict);
            // Sem índice isolado em UsuarioId: o índice único
            // (UsuarioId, CodigoFonte, IdentificadorExterno) já
            // cobre buscas pelo proprietário.
        });

    }
}