-- Backfill do E1.2: associa os registros existentes à conta proprietária.
-- Uso (Guid sem aspas embutidas; :'proprietario_id' já vira literal SQL):
--   psql -v ON_ERROR_STOP=1 -v proprietario_id="<guid>" \
--        -v proprietario_email="<email>" -f backfill-usuarioid.sql
-- Executar com a API parada. Idempotente: só atualiza registros ainda
-- sem proprietário, e a validação final aborta a transação se qualquer
-- registro das seis tabelas não estiver associado ao Guid informado.

BEGIN;

-- Contagens antes
SELECT 'DemandasAcademicas' AS tabela, count(*) AS total,
       count(*) FILTER (WHERE "UsuarioId" IS NULL) AS sem_dono
FROM "DemandasAcademicas"
UNION ALL
SELECT 'SessoesEstudo', count(*),
       count(*) FILTER (WHERE "UsuarioId" IS NULL)
FROM "SessoesEstudo"
UNION ALL
SELECT 'DisponibilidadesEstudo', count(*),
       count(*) FILTER (WHERE "UsuarioId" IS NULL)
FROM "DisponibilidadesEstudo"
UNION ALL
SELECT 'Cadernos', count(*),
       count(*) FILTER (WHERE "UsuarioId" IS NULL)
FROM "Cadernos"
UNION ALL
SELECT 'Concursos', count(*),
       count(*) FILTER (WHERE "UsuarioId" IS NULL)
FROM "Concursos"
UNION ALL
SELECT 'ConcursosOrigensExternas', count(*),
       count(*) FILTER (WHERE "UsuarioId" IS NULL)
FROM "ConcursosOrigensExternas";

-- Atribuição do proprietário
UPDATE "DemandasAcademicas" SET "UsuarioId" = :'proprietario_id'::uuid
WHERE "UsuarioId" IS NULL;
UPDATE "SessoesEstudo" SET "UsuarioId" = :'proprietario_id'::uuid
WHERE "UsuarioId" IS NULL;
UPDATE "DisponibilidadesEstudo" SET "UsuarioId" = :'proprietario_id'::uuid
WHERE "UsuarioId" IS NULL;
UPDATE "Cadernos" SET "UsuarioId" = :'proprietario_id'::uuid
WHERE "UsuarioId" IS NULL;
UPDATE "Concursos" SET "UsuarioId" = :'proprietario_id'::uuid
WHERE "UsuarioId" IS NULL;
UPDATE "ConcursosOrigensExternas" SET "UsuarioId" = :'proprietario_id'::uuid
WHERE "UsuarioId" IS NULL;

-- Contagens depois: sem_dono deve ser zero nas seis tabelas
SELECT 'DemandasAcademicas' AS tabela, count(*) AS total,
       count(*) FILTER (WHERE "UsuarioId" IS NULL) AS sem_dono
FROM "DemandasAcademicas"
UNION ALL
SELECT 'SessoesEstudo', count(*),
       count(*) FILTER (WHERE "UsuarioId" IS NULL)
FROM "SessoesEstudo"
UNION ALL
SELECT 'DisponibilidadesEstudo', count(*),
       count(*) FILTER (WHERE "UsuarioId" IS NULL)
FROM "DisponibilidadesEstudo"
UNION ALL
SELECT 'Cadernos', count(*),
       count(*) FILTER (WHERE "UsuarioId" IS NULL)
FROM "Cadernos"
UNION ALL
SELECT 'Concursos', count(*),
       count(*) FILTER (WHERE "UsuarioId" IS NULL)
FROM "Concursos"
UNION ALL
SELECT 'ConcursosOrigensExternas', count(*),
       count(*) FILTER (WHERE "UsuarioId" IS NULL)
FROM "ConcursosOrigensExternas";

-- Validação forte antes do COMMIT: a conta precisa ser a proprietária
-- esperada (Guid + e-mail) e todos os registros das seis tabelas
-- precisam estar associados exatamente a ela. Qualquer divergência
-- levanta exceção e aborta a transação.
-- Variáveis do psql não são interpoladas dentro de blocos $$...$$;
-- por isso são passadas via configuração local da transação.
SELECT set_config('cadernoatlas.proprietario_id',
                  :'proprietario_id', true),
       set_config('cadernoatlas.proprietario_email',
                  :'proprietario_email', true);

DO $$
DECLARE
    proprietario uuid :=
        current_setting('cadernoatlas.proprietario_id')::uuid;
    divergentes bigint;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "AspNetUsers"
        WHERE "Id" = proprietario
          AND "NormalizedEmail" = upper(
              current_setting('cadernoatlas.proprietario_email'))
    ) THEN
        RAISE EXCEPTION 'Conta proprietária não confere (Guid/e-mail).';
    END IF;

    SELECT
        (SELECT count(*) FROM "DemandasAcademicas"
         WHERE "UsuarioId" IS DISTINCT FROM proprietario)
        + (SELECT count(*) FROM "SessoesEstudo"
           WHERE "UsuarioId" IS DISTINCT FROM proprietario)
        + (SELECT count(*) FROM "DisponibilidadesEstudo"
           WHERE "UsuarioId" IS DISTINCT FROM proprietario)
        + (SELECT count(*) FROM "Cadernos"
           WHERE "UsuarioId" IS DISTINCT FROM proprietario)
        + (SELECT count(*) FROM "Concursos"
           WHERE "UsuarioId" IS DISTINCT FROM proprietario)
        + (SELECT count(*) FROM "ConcursosOrigensExternas"
           WHERE "UsuarioId" IS DISTINCT FROM proprietario)
    INTO divergentes;

    IF divergentes > 0 THEN
        RAISE EXCEPTION
            'Backfill incompleto: % registro(s) fora do proprietário.',
            divergentes;
    END IF;
END $$;

COMMIT;
