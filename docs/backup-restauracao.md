# Backup, restauração e retenção

Este é o procedimento operacional de backup do piloto fechado do
CadernoAtlas. Ele prepara a rotina exigida antes da janela A3, mas
não executa backup, não cria conta e não libera acesso remoto por si
só. Backup contém a conta e os registros de estudo de todas as
pessoas no banco; trate cada arquivo e manifesto como segredo, fora
do repositório, de conversas e de logs compartilhados.

## 1. Regra da rotina

- **Antes da A3:** um backup válido e uma restauração ensaiada em
  banco local descartável, com contagens e login de conferência.
- **Durante o piloto:** um backup por semana, no dia fixo registrado
  no controle operacional privado antes da A3. João é o responsável
  pela execução, pela conferência e pelo descarte.
- **Backups extraordinários:** antes de migration, mudança de
  hospedagem, exclusão de usuário, restauração sobre ambiente real
  ou outra janela destrutiva. Eles seguem a mesma retenção, salvo
  decisão explícita registrada com nova data de descarte.
- **Retenção:** 28 dias corridos a partir da criação. Na revisão
  semanal, João lista os candidatos, confirma que existe backup mais
  recente íntegro e exclui os expirados. O script de retenção sempre
  preserva o backup mais recente, mesmo se a rotina atrasar.
- **Ensaio de restauração:** antes da A3, pelo menos uma vez durante
  os 30 dias do piloto e depois de mudança relevante de schema ou
  hospedagem. `pg_restore --list` e SHA-256 são conferência de
  integridade do arquivo; não substituem restaurar e entrar no
  sistema.

Não prometa disponibilidade nem recuperação instantânea a partir
desta rotina: entre dois backups semanais pode haver até uma semana
de registros fora da cópia mais recente.

## 2. Proteção do arquivo

`pg_dump -Fc` usa formato customizado compactado, mas **não
criptografa**. Escolha uma destas proteções antes do primeiro backup
do piloto e registre a escolha no controle operacional privado:

1. **Criptografia com `age` (preferencial):** o script recebe apenas
   a chave pública do destinatário, gera `.dump.age` e remove o dump
   em claro depois de validar o arquivo criptografado. A chave
   privada fica fora do destino dos backups, em cofre ou mídia
   separada, e nunca entra no repositório ou na conversa.
2. **Destino protegido:** volume ou armazenamento privado com
   criptografia em repouso, acesso restrito a João, autenticação
   forte e, quando houver sincronização, histórico/versionamento
   conhecido. Nesse caso o operador confirma explicitamente com
   `-ConfirmoDestinoProtegido`; o script não consegue provar a
   proteção do destino.

O manifesto JSON fica junto do artefato e também é sensível: contém
host, banco, contagens por usuário e hash, embora não contenha senha
nem conteúdo de estudo. Não envie manifesto, dump ou saída com
identificadores para chat, issue ou log público.

Os scripts recusam destino dentro do repositório. Como defesa
adicional, `.gitignore` ignora `*.dump` e `*.dump.age`, mas isso não
autoriza guardar backup na árvore do projeto.

## 3. Conexões e segredos

O backup usa uma connection string própria, com **endpoint direto**,
separada da conexão da API, que pode usar pooler:

```text
CADERNOATLAS_BACKUP_CONNECTION_STRING=<connection-string-direta-local>
```

Defina a variável somente na sessão do PowerShell ou no `.env` local
ignorado pelo Git. Não imprima o `.env`, não cole a connection string
na conversa e não a passe como argumento de comando. O script lê a
sessão primeiro e o `.env` depois, compara host e banco com os
valores esperados informados na chamada, recusa host com `-pooler` e
entrega a senha às ferramentas PostgreSQL apenas por variável de
ambiente do processo.

O ensaio usa outra variável, apontando somente para PostgreSQL local
e para um banco descartável cujo nome termina em
`_restauracao_teste`:

```text
CADERNOATLAS_RESTAURACAO_TESTE_CONNECTION_STRING=<connection-string-local-de-ensaio>
```

Não reutilize a conexão do Neon, do banco de desenvolvimento ou do
banco `cadernoatlas_test` da suíte para o ensaio. O script de
restauração recusa host não local, nome fora do padrão e banco que já
tenha tabelas em `public`; ele não apaga nem recria banco.

## 4. Fazer o backup semanal

Pré-condições:

- destino protegido ou destinatário `age` definido;
- host direto e banco esperados conferidos fora da conversa;
- ferramentas `pg_dump`, `pg_restore` e `psql` compatíveis com o
  servidor disponíveis no PATH ou em
  `-DiretorioBinariosPostgreSql`;
- para contagens exatamente comparáveis, nenhuma escrita durante o
  backup. Sem essa confirmação, o dump continua válido, mas as
  contagens do manifesto são referência operacional, porque são
  coletadas em consulta separada do snapshot interno do `pg_dump`.

Exemplo guardado, com placeholders que devem ser substituídos
localmente, nunca por segredos:

```powershell
$ErrorActionPreference = "Stop"
Set-Location C:\Users\user\source\CadernoAtlas

.\scripts\backup\Novo-BackupCadernoAtlas.ps1 `
    -Destino "<pasta-protegida-fora-do-repositorio>" `
    -HostEsperado "<host-direto-esperado>" `
    -BancoEsperado "<banco-esperado>" `
    -DiretorioBinariosPostgreSql "C:\PostgreSQL\pgsql\bin" `
    -DestinatarioAge "<chave-publica-age>" `
    -ConfirmoSemEscritasDuranteBackup
if ($LASTEXITCODE -ne 0) { throw "Backup falhou." }
```

Sem `age`, troque `-DestinatarioAge` por
`-ConfirmoDestinoProtegido`. Se não for possível garantir ausência de
escritas, remova `-ConfirmoSemEscritasDuranteBackup` e registre a
limitação no controle operacional.

O script:

1. valida destino fora do repositório, host, banco e endpoint direto;
2. coleta contagens de tabelas, raízes por usuário e última
   migration, sem ler conteúdo de estudo;
3. gera `cadernoatlas-AAAAMMDD-HHMMSS.dump` em arquivo `.partial`;
4. valida o dump com `pg_restore --list`;
5. criptografa com `age`, quando configurado, e remove o dump em
   claro;
6. calcula SHA-256 e grava o manifesto JSON com data, retenção de
   28 dias, proteção, tamanho, hash e snapshot de contagens;
7. em caso de falha, remove artefatos parciais criados na tentativa.

Guarde a saída mínima no controle operacional privado: nome do
arquivo, data, hash, proteção usada e se houve confirmação de
ausência de escritas. Não registre senha, connection string ou
conteúdo dos registros.

## 5. Ensaiar a restauração

O ensaio restaura em banco local vazio e descartável. Crie esse banco
antes, por procedimento local separado e com destino conferido; o
script não executa `CREATE DATABASE`, `DROP DATABASE` nem limpeza de
tabelas. Um nome adequado é `cadernoatlas_restauracao_teste`.

Com a variável de ensaio definida na sessão ou no `.env` local:

```powershell
$ErrorActionPreference = "Stop"
Set-Location C:\Users\user\source\CadernoAtlas

.\scripts\backup\Testar-RestauracaoCadernoAtlas.ps1 `
    -ArquivoBackup "<pasta-protegida>\cadernoatlas-AAAAMMDD-HHMMSS.dump.age" `
    -ArquivoManifesto "<pasta-protegida>\cadernoatlas-AAAAMMDD-HHMMSS.json" `
    -BancoDestinoEsperado "cadernoatlas_restauracao_teste" `
    -DiretorioBinariosPostgreSql "C:\PostgreSQL\pgsql\bin" `
    -IdentidadeAge "<caminho-da-chave-privada-age>"
if ($LASTEXITCODE -ne 0) { throw "Ensaio de restauracao falhou." }
```

Para dump sem `age`, omita `-IdentidadeAge`. O script:

1. confere o SHA-256 contra o manifesto;
2. descriptografa, quando necessário, somente em diretório
   temporário removido ao final;
3. valida o dump com `pg_restore --list`;
4. confirma que o destino é local, tem o nome esperado e está vazio;
5. converte o dump para SQL temporário e remove apenas linhas
   `ALTER COLUMN ... SET (pg_attver=...);`, atributo interno já
   observado em dumps do Neon e desconhecido pelo PostgreSQL local;
6. restaura com `ON_ERROR_STOP=1`, sem dono nem privilégios do
   ambiente de origem;
7. compara contagens e última migration com o manifesto e inventaria
   as FKs diretas para `AspNetUsers`.

Critério de aprovação do ensaio:

- restauração termina sem erro;
- contagens conferem, ou divergências são explicadas por escritas
  durante o backup e investigadas;
- última migration e inventário de FKs conferem com o esperado;
- uma instância local da API apontada para o banco restaurado sobe e
  o login de conferência da conta proprietária funciona, sem
  compartilhar senha, cookie ou token;
- exclusões e revogações posteriores ao backup são reaplicadas
  antes de qualquer abertura de acesso, conforme a seção 7.

Depois do login de conferência, pare a API local. Apagar o banco de
ensaio é uma operação separada, manual e guardada; confira host e
nome antes de qualquer `DROP DATABASE`. Não transforme o banco de
ensaio em ambiente de uso.

## 6. Retenção e descarte

Na revisão semanal, primeiro liste sem excluir:

```powershell
$ErrorActionPreference = "Stop"
Set-Location C:\Users\user\source\CadernoAtlas

.\scripts\backup\Remover-BackupsExpiradosCadernoAtlas.ps1 `
    -Destino "<pasta-protegida-fora-do-repositorio>"
```

Confira nomes e datas. Só então execute o descarte:

```powershell
.\scripts\backup\Remover-BackupsExpiradosCadernoAtlas.ps1 `
    -Destino "<pasta-protegida-fora-do-repositorio>" `
    -Executar `
    -ConfirmoDescarte
```

O script reconhece somente `cadernoatlas-AAAAMMDD-HHMMSS.dump` e
`.dump.age`, usa a data do nome, preserva o mais recente e remove o
manifesto correspondente dos candidatos com mais de 28 dias. Arquivos
fora do padrão não são apagados automaticamente; investigue-os
manualmente. Se o destino tiver lixeira, versionamento ou cópias de
sincronização, o descarte só está completo quando essas cópias também
expirarem ou forem removidas conforme a política do destino.

Registre no controle operacional privado a data do descarte e os
nomes removidos. João é o responsável por esse registro e por não
deixar a retenção virar acúmulo indefinido.

## 7. Exclusão de usuário, backups e restauração

Excluir a conta da base ativa **não elimina imediatamente** cópias
que já estejam em backups retidos. Com retenção de 28 dias, uma cópia
feita imediatamente antes da exclusão pode permanecer por até 28
dias, além do tempo de expiração de lixeira/versionamento do
destino. O texto apresentado à pessoa do piloto precisa dizer isso
sem prometer exclusão imediata de todas as cópias.

Mantenha, fora do repositório, um registro operacional privado de
exclusões e revogações posteriores a cada backup, com o mínimo
necessário para reaplicá-las: data da solicitação, data da execução,
identificador da conta e backups ainda retidos que a contêm. Depois
de restaurar qualquer backup:

1. não abra acesso antes de consultar esse registro;
2. reaplique exclusões solicitadas depois da data do backup;
3. reaplique revogações e redefinições administrativas posteriores,
   quando existirem;
4. confira contagens e só então considere o ambiente restaurado.

Sem esse passo, uma restauração pode ressuscitar conta e registros
já excluídos.

### Inventário atual de FKs para `AspNetUsers`

Conferido no modelo atual da `main` `c5dbd4d`. Antes de uma exclusão
real, execute
[`scripts/backup/inventario-fks-aspnetusers.sql`](../scripts/backup/inventario-fks-aspnetusers.sql)
no banco alvo, em modo somente leitura, e trate o resultado do banco
como autoridade: schema aplicado pode divergir do repositório.

| Tabela de origem | Coluna | Ação ao excluir usuário |
|---|---|---|
| `DemandasAcademicas` | `UsuarioId` | `RESTRICT` |
| `SessoesEstudo` | `UsuarioId` | `RESTRICT` |
| `DisponibilidadesEstudo` | `UsuarioId` | `RESTRICT` |
| `Cadernos` | `UsuarioId` | `RESTRICT` |
| `Concursos` | `UsuarioId` | `RESTRICT` |
| `ConcursosOrigensExternas` | `UsuarioId` | `RESTRICT` |
| `AspNetUserClaims` | `UserId` | `CASCADE` |
| `AspNetUserLogins` | `UserId` | `CASCADE` |
| `AspNetUserTokens` | `UserId` | `CASCADE` |

Não há tabelas de papéis do Identity no modelo atual, porque o
contexto é `IdentityUserContext<Usuario, Guid>`, sem papéis. Se o
inventário ao vivo mostrar `AspNetUserRoles` ou qualquer FK nova, o
procedimento de exclusão deve ser revisado antes de executar.

Filhos indiretos que também precisam entrar nas contagens e na ordem
de exclusão:

- `TarefasDemanda` → `DemandasAcademicas` (`CASCADE`);
- `SecoesCaderno` → `Cadernos` (`CASCADE`) e `AnotacoesCaderno` →
  `SecoesCaderno` (`CASCADE`);
- `DisciplinasEdital` → `Concursos` (`CASCADE`) e `TopicosEdital` →
  `DisciplinasEdital` e para si mesmo (`CASCADE`);
- `ConcursosOrigensExternas` também referencia
  `Concursos(Id, UsuarioId)` (`CASCADE`), além da FK direta
  `RESTRICT` para o usuário;
- `SessoesEstudo` referencia demanda ou tarefa com `SET NULL`, mas as
  sessões do usuário são raiz própria e devem ser excluídas
  explicitamente.

Ordem mínima para o procedimento de exclusão, sempre com backup
prévio, acesso revogado, transação única, contagens antes/depois e
confirmação de que outras contas não mudaram:

1. `SessoesEstudo` do usuário;
2. `TarefasDemanda` das demandas do usuário e depois
   `DemandasAcademicas`;
3. `DisponibilidadesEstudo`;
4. `AnotacoesCaderno`, `SecoesCaderno` e `Cadernos`;
5. `TopicosEdital`, `DisciplinasEdital`,
   `ConcursosOrigensExternas` e `Concursos`;
6. `AspNetUserClaims`, `AspNetUserLogins` e `AspNetUserTokens`,
   explicitamente, mesmo com `CASCADE`;
7. `AspNetUsers`;
8. verificação de zero registros do usuário em todas as tabelas
   acima e de contagens inalteradas das demais contas antes do
   commit.

Esta seção fixa inventário, ordem e limites. O SQL destrutivo final
de exclusão não faz parte da P3: ele deve ser montado e revisado na
janela concreta, com o inventário ao vivo e o backup prévio
confirmados.

## 8. Arquivos desta rotina

- [`scripts/backup/Novo-BackupCadernoAtlas.ps1`](../scripts/backup/Novo-BackupCadernoAtlas.ps1)
  — cria dump, manifesto e hash.
- [`scripts/backup/Testar-RestauracaoCadernoAtlas.ps1`](../scripts/backup/Testar-RestauracaoCadernoAtlas.ps1)
  — restaura somente em banco local vazio de ensaio.
- [`scripts/backup/Remover-BackupsExpiradosCadernoAtlas.ps1`](../scripts/backup/Remover-BackupsExpiradosCadernoAtlas.ps1)
  — lista e, com confirmação, remove expirados.
- [`scripts/backup/CadernoAtlasBackup.psm1`](../scripts/backup/CadernoAtlasBackup.psm1)
  — leitura de ambiente, conexão e validações compartilhadas.
- [`scripts/backup/consultas-contagens.sql`](../scripts/backup/consultas-contagens.sql)
  — snapshot agregado de contagens.
- [`scripts/backup/inventario-fks-aspnetusers.sql`](../scripts/backup/inventario-fks-aspnetusers.sql)
  — inventário somente leitura das FKs diretas.
- [`scripts/backup/verificar-banco-vazio.sql`](../scripts/backup/verificar-banco-vazio.sql)
  — guarda do banco de ensaio.
