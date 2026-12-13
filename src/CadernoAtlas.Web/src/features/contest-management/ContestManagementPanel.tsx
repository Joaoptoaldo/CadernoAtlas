import './contest-management.css'
import { useMemo, useState } from 'react'
import EmptyState from '../../components/ui/EmptyState'
import StatusMessage from '../../components/ui/StatusMessage'
import ContestForm from './ContestForm'
import ContestDisciplinesPanel from '../contest-disciplines/ContestDisciplinesPanel'
import type { LoadState } from '../shared/loadState'
import type {
  ConcursoGerenciado,
  ConcursoGerenciadoRequest,
} from './contestManagementTypes'
import type { ContestMutationState } from './useContestManagementMutations'

type ContestFormMode = 'create' | 'edit' | null

interface ContestManagementPanelProps {
  state: LoadState<ConcursoGerenciado[]>
  onRetry: () => void
  formMode: ContestFormMode
  editingContest: ConcursoGerenciado | null
  mutationState: ContestMutationState
  isSubmitting: boolean
  isReconciling: boolean
  onStartCreate: () => void
  onStartEdit: (contest: ConcursoGerenciado) => void
  onSubmit: (request: ConcursoGerenciadoRequest) => Promise<void>
  onCancelForm: () => void
  onReconcile: () => Promise<void>
  onAcceptPossibleMatch: () => ConcursoGerenciado | null
  onStopTracking: () => void
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .trim()
}

function formatDate(value: string | null): string {
  if (!value) return 'Não informada'

  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`)

  if (Number.isNaN(date.getTime())) return 'Não informada'

  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC',
  }).format(date)
}

function formatDateTime(value: string | null): string {
  if (!value) return 'Não informado'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return 'Não informado'

  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date)
}

function getSafeExternalUrl(value: string | null): string | null {
  if (!value) return null

  try {
    const url = new URL(value)

    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.toString()
      : null
  } catch {
    return null
  }
}

function DetailField({
  label,
  value,
}: {
  label: string
  value: string
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

function ExternalOrigin({
  origem,
}: {
  origem: ConcursoGerenciado['origensExternas'][number]
}) {
  const links = [
    {
      label: 'Site da fonte',
      url: origem.urlFonte,
    },
    {
      label: 'Registro de origem',
      url: origem.urlOrigem,
    },
    {
      label: 'Consultar edital ou página oficial',
      url: origem.urlEditalOuPaginaOficial,
    },
    {
      label: 'Consultar licença',
      url: origem.urlLicenca,
    },
  ]

  return (
    <article className="contest-management-origin">
      <div className="contest-management-origin-heading">
        <strong>{origem.nomeFonte}</strong>
        <span>{origem.codigoFonte}</span>
      </div>

      <dl className="contest-management-details">
        <DetailField
          label="Identificador externo"
          value={origem.identificadorExterno}
        />
        <DetailField
          label="Licença"
          value={origem.licenca}
        />
        <DetailField
          label="Atribuição"
          value={origem.atribuicao}
        />
        <DetailField
          label="Referência do catálogo"
          value={formatDate(origem.dataReferenciaCatalogo)}
        />
        <DetailField
          label="Atualização do catálogo"
          value={formatDateTime(origem.catalogoAtualizadoEm)}
        />
        <DetailField
          label="Importado em"
          value={formatDateTime(origem.importadoEmUtc)}
        />
      </dl>

      <div className="contest-management-origin-links">
        {links.map((link) => {
          const safeUrl = getSafeExternalUrl(link.url)

          if (!safeUrl) return null

          return (
            <a
              key={link.label}
              href={safeUrl}
              target="_blank"
              rel="noreferrer"
            >
              {link.label}
            </a>
          )
        })}
      </div>
    </article>
  )
}

function ContestDetails({
  contest,
  onEdit,
  isEditDisabled,
  onManageDisciplines,
  isManageDisciplinesDisabled,
}: {
  contest: ConcursoGerenciado
  onEdit: () => void
  isEditDisabled: boolean
  onManageDisciplines: () => void
  isManageDisciplinesDisabled: boolean
}) {
  const hasExternalOrigins = contest.origensExternas.length > 0

  return (
    <section
      className="contest-management-detail-panel"
      aria-labelledby="contest-management-detail-title"
      aria-label="Detalhes do concurso"
    >
      <div className="contest-management-detail-heading">
        <div>
          <p className="eyebrow">DETALHES DO CADASTRO</p>
          <h3 id="contest-management-detail-title">
            {contest.nome}
          </h3>
          <p className="contest-management-muted">
            {contest.orgao}
          </p>
        </div>

        <span
          className={`contest-management-origin-badge ${
            hasExternalOrigins ? 'contest-management-origin-external' : ''
          }`}
        >
          {hasExternalOrigins ? 'Importado' : 'Cadastro manual'}
        </span>
      </div>

      <dl className="contest-management-details">
        <DetailField
          label="Nome"
          value={contest.nome}
        />
        <DetailField
          label="Órgão"
          value={contest.orgao}
        />
        <DetailField
          label="Banca"
          value={contest.banca ?? 'Não informada'}
        />
        <DetailField
          label="Número do edital"
          value={contest.numeroEdital ?? 'Não informado'}
        />
        <DetailField
          label="Data de publicação"
          value={formatDate(contest.dataPublicacao)}
        />
        <DetailField
          label="Data da prova"
          value={formatDate(contest.dataProva)}
        />
        <DetailField
          label="Cadastro criado em"
          value={formatDateTime(contest.criadoEm)}
        />
      </dl>

      <section
        className="contest-management-origins"
        aria-labelledby="contest-management-origins-title"
      >
        <h4 id="contest-management-origins-title">
          Proveniência
        </h4>

        {hasExternalOrigins ? (
          contest.origensExternas.map((origem) => (
            <ExternalOrigin
              key={`${origem.codigoFonte}-${origem.identificadorExterno}`}
              origem={origem}
            />
          ))
        ) : (
          <p className="contest-management-muted">
            Este concurso foi cadastrado manualmente.
          </p>
        )}
      </section>

      <div className="contest-management-detail-actions">
        <button
          className="button button-secondary"
          type="button"
          onClick={onEdit}
          disabled={isEditDisabled}
        >
          Editar concurso
        </button>
        <button
          className="button button-secondary"
          type="button"
          onClick={onManageDisciplines}
          disabled={isManageDisciplinesDisabled}
        >
          Gerenciar disciplinas
        </button>
      </div>
    </section>
  )
}

export default function ContestManagementPanel({
  state,
  onRetry,
  formMode,
  editingContest,
  mutationState,
  isSubmitting,
  isReconciling,
  onStartCreate,
  onStartEdit,
  onSubmit,
  onCancelForm,
  onReconcile,
  onAcceptPossibleMatch,
  onStopTracking,
}: ContestManagementPanelProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedContestId, setSelectedContestId] = useState<number | null>(null)
  const [disciplinesContestId, setDisciplinesContestId] = useState<number | null>(null)

  const filteredContests = useMemo(() => {
    const contests = state.data ?? []
    const normalizedTerm = normalizeSearch(searchTerm)

    if (!normalizedTerm) return contests

    return contests.filter((contest) => {
      const searchableContent = normalizeSearch([
        contest.nome,
        contest.orgao,
        contest.banca ?? '',
      ].join(' '))

      return searchableContent.includes(normalizedTerm)
    })
  }, [state.data, searchTerm])

  const selectedContest = filteredContests.find(
    (contest) => contest.id === selectedContestId,
  ) ?? null

  // Concurso cuja sub-visão de disciplinas está aberta. É resolvido
  // a partir da lista completa (state.data), não da lista filtrada
  // pela busca, para que o concurso não se perca enquanto a
  // sub-visão está aberta.
  const disciplinesContest =
    disciplinesContestId === null
      ? null
      : (state.data ?? []).find(
          (contest) => contest.id === disciplinesContestId,
        ) ?? null

  function handleOpenDisciplines(contest: ConcursoGerenciado): void {
    setSelectedContestId(contest.id)
    setDisciplinesContestId(contest.id)
  }

  function handleSelectContest(contestId: number): void {
    if (disciplinesContestId !== null) return

    setSelectedContestId(contestId)
  }

  function handleBackFromDisciplines(): void {
    setDisciplinesContestId(null)

    // Se a busca atual filtra o concurso selecionado, os detalhes
    // dele não reapareceriam ao voltar. Nesse caso, limpa a busca
    // para restaurar o contexto do concurso.
    if (
      selectedContestId !== null &&
      !filteredContests.some((contest) => contest.id === selectedContestId)
    ) {
      setSearchTerm('')
    }
  }

  function handleAcceptPossibleMatch(): void {
    const contest = onAcceptPossibleMatch()

    if (contest) {
      setSelectedContestId(contest.id)
    }
  }

  return (
    <section
      className="panel contest-management-panel"
      aria-labelledby="contest-management-panel-title"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">GESTÃO DE EDITAIS</p>
          <h2 id="contest-management-panel-title">
            Concursos cadastrados
          </h2>
          <p className="panel-description">
            Consulte os concursos registrados no CadernoAtlas e suas respectivas origens.
          </p>
        </div>

        <div className="contest-management-panel-actions">
          <button
            className="button button-primary"
            type="button"
            onClick={onStartCreate}
            disabled={
              state.status !== 'success' ||
              state.data === null ||
              formMode !== null ||
              disciplinesContestId !== null ||
              isSubmitting ||
              isReconciling
            }
          >
            Cadastrar concurso
          </button>

          <span className="count-badge">
            {state.data?.length ?? 0}
          </span>
        </div>
      </div>

      <div className="contest-management-toolbar">
        <label
          className="contest-management-search"
          htmlFor="contest-management-search"
        >
          Buscar por nome, órgão ou banca
          <input
            className="form-control"
            id="contest-management-search"
            type="search"
            maxLength={150}
            placeholder="Digite para pesquisar..."
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
          />
        </label>

        {state.data && (
          <span className="contest-management-result-count">
            {filteredContests.length} de {state.data.length} concursos
          </span>
        )}
      </div>

      {state.status === 'loading' && !state.data && (
        <div className="contest-management-loading" role="status">
          <span className="planning-spinner" aria-hidden="true" />
          <span>Carregando concursos...</span>
        </div>
      )}

      {state.status === 'error' && !state.data && (
        <StatusMessage
          title="Não foi possível carregar os concursos"
          description={state.error}
          onRetry={onRetry}
          variant="danger"
        />
      )}

      {state.status === 'loading' && state.data && (
        <p className="contest-management-refresh-status" role="status">
          Atualizando lista de concursos...
        </p>
      )}

      {state.status === 'error' && state.data && (
        <StatusMessage
          title="A lista pode estar desatualizada"
          description={state.error}
          onRetry={onRetry}
          compact
          variant="warning"
        />
      )}

      {state.data && (
        <div className="contest-management-content">
          <section
            className="contest-management-list"
            aria-label="Concursos cadastrados"
          >
            {filteredContests.length === 0 ? (
              <EmptyState
                title={
                  state.data.length === 0
                    ? 'Nenhum concurso cadastrado'
                    : 'Nenhum concurso encontrado'
                }
                description={
                  state.data.length === 0
                    ? 'Os concursos cadastrados aparecerão aqui.'
                    : 'Não encontramos concursos com os critérios informados.'
                }
                icon="book"
              />
            ) : (
              filteredContests.map((contest) => {
                const selected = selectedContestId === contest.id
                const imported = contest.origensExternas.length > 0

                return (
                  <article
                    className={`contest-management-card ${
                      selected ? 'contest-management-card-selected' : ''
                    }`}
                    key={contest.id}
                  >
                    <div className="contest-management-card-heading">
                      <div>
                        <h3>{contest.nome}</h3>
                        <p>{contest.orgao}</p>
                      </div>

                      <span
                        className={`contest-management-origin-badge ${
                          imported ? 'contest-management-origin-external' : ''
                        }`}
                      >
                        {imported ? 'Importado' : 'Manual'}
                      </span>
                    </div>

                    <div className="contest-management-card-meta">
                      <span>
                        Banca: {contest.banca ?? 'Não informada'}
                      </span>
                      {contest.numeroEdital && (
                        <span>
                          Edital: {contest.numeroEdital}
                        </span>
                      )}
                    </div>

                    <button
                      className="button button-secondary contest-management-detail-button"
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleSelectContest(contest.id)}
                      disabled={disciplinesContestId !== null}
                    >
                      {selected ? 'Selecionado' : 'Ver detalhes'}
                    </button>
                  </article>
                )
              })
            )}
          </section>

          <div className="contest-management-details-column">
            {disciplinesContest && (
              <ContestDisciplinesPanel
                contest={disciplinesContest}
                onBack={handleBackFromDisciplines}
              />
            )}

            {disciplinesContest === null && formMode === 'create' && (
              <ContestForm
                mode="create"
                mutationState={mutationState}
                isReconciling={isReconciling}
                onSubmit={onSubmit}
                onCancel={onCancelForm}
                onReconcile={onReconcile}
                onAcceptPossibleMatch={handleAcceptPossibleMatch}
                onStopTracking={onStopTracking}
              />
            )}

            {disciplinesContest === null && formMode === 'edit' && editingContest && (
              <ContestForm
                key={`edit-${editingContest.id}`}
                mode="edit"
                initialValue={editingContest}
                mutationState={mutationState}
                isReconciling={isReconciling}
                onSubmit={onSubmit}
                onCancel={onCancelForm}
                onReconcile={onReconcile}
                onAcceptPossibleMatch={handleAcceptPossibleMatch}
                onStopTracking={onStopTracking}
              />
            )}

            {disciplinesContest === null && formMode === null && selectedContest && (
              <ContestDetails
                contest={selectedContest}
                onEdit={() => onStartEdit(selectedContest)}
                isEditDisabled={state.status !== 'success'}
                onManageDisciplines={() => handleOpenDisciplines(selectedContest)}
                isManageDisciplinesDisabled={state.status !== 'success'}
              />
            )}

            {disciplinesContest === null && formMode === null && !selectedContest && (
              <div className="contest-management-detail-placeholder" role="status">
                <span className="eyebrow">CONSULTA</span>
                <strong>Selecione um concurso</strong>
                <p>
                  Escolha um item da lista para consultar seus dados e sua proveniência.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}