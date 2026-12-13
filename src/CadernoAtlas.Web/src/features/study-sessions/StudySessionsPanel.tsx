import './study-sessions.css'
import { useStudySessionUncertainEdits } from './useStudySessionUncertainEdits'
import { useMemo, useState, useCallback, useRef } from 'react'
import StatusMessage from '../../components/ui/StatusMessage'
import EmptyState from '../../components/ui/EmptyState'
import StudySessionForm from './StudySessionForm'
import StudySessionDetail from './StudySessionDetail'
import SessionConfirmModal from './SessionConfirmModal'
import { isMutationSyncError } from '../shared/mutationOutcome'
import { isHttpError } from '../../apiClient'
import {
  getSituacaoPresentation,
  matchesSituacaoFilter,
  situacaoOptions,
  type StudySessionTransition,
  type StudySessionsPanelProps,
} from './studySessionTypes'

function formatDate(dateStr: string): string {
  const [year, month, day] = dateStr.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  return new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).format(date).replace('.', '')
}

function formatTime(timeStr: string): string {
  return timeStr.slice(0, 5)
}

function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  if (hours === 0) return `${mins}min`
  if (mins === 0) return `${hours}h`
  return `${hours}h${String(mins).padStart(2, '0')}`
}

export default function StudySessionsPanel({
  state,
  onRetry,
  demands,
  onLoadTasks,
  onCreate,
  onReconcile,
  creationOutcomeUnknown,
  onCreationOutcomeUnknownChange,
  onUpdate,
  onReconcileEdit,
  onTransition,
  onDelete,
  isTransitioning,
  isUncertain,
  isDeleteUncertain,
  getErrorMessage,
}: StudySessionsPanelProps) {
  const [dataDeFilter, setDataDeFilter] = useState('')
  const [dataAteFilter, setDataAteFilter] = useState('')
  const [situacaoFilter, setSituacaoFilter] = useState('')
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [transitioningSessionId, setTransitioningSessionId] = useState<number | null>(null)
  const [transitionError, setTransitionError] = useState<string | null>(null)
  const [deleteErrors, setDeleteErrors] = useState<Record<number, string>>({})
  const [deleteSyncFailed, setDeleteSyncFailed] = useState<Set<number>>(new Set())
  const [deletingSessionIds, setDeletingSessionIds] = useState<Set<number>>(new Set())
  // useRef para proteção síncrona contra duplo clique - verifica antes do render
  const processingDeleteRef = useRef<Set<number>>(new Set())
  // useStudySessionUncertainEdits para verificar se há edições incertas
  const { isUncertainEdit } = useStudySessionUncertainEdits()

  // Modal de confirmação
  const [confirmAction, setConfirmAction] = useState<{
    open: boolean
    type: 'delete' | 'transition'
    sessionId: number
    transition?: StudySessionTransition
  } | null>(null)

  const setDeleteErrorForSession = useCallback((sessionId: number, error: string | null) => {
    setDeleteErrors((prev) => {
      if (!error) {
        if (!(sessionId in prev)) return prev
        const next = { ...prev }
        delete next[sessionId]
        return next
      }
      return { ...prev, [sessionId]: error }
    })
  }, [])

  const handleDeleteSyncFailure = useCallback((sessionId: number, message: string) => {
    setDeleteSyncFailed((prev) => {
      const next = new Set(prev)
      next.add(sessionId)
      return next
    })
    setDeleteErrorForSession(sessionId, message)
  }, [setDeleteErrorForSession])

  const handleRetrySync = useCallback(async (sessionId: number) => {
    setDeleteErrorForSession(sessionId, null)
    try {
      await onReconcile()
      setDeleteSyncFailed((prev) => {
        if (!prev.has(sessionId)) return prev
        const next = new Set(prev)
        next.delete(sessionId)
        return next
      })
    } catch (error: unknown) {
      handleDeleteSyncFailure(
        sessionId,
        error instanceof Error ? error.message : 'Não foi possível atualizar a lista.'
      )
    }
  }, [onReconcile, setDeleteErrorForSession, handleDeleteSyncFailure])

  const handleDelete = useCallback(async (sessionId: number) => {
    // Proteção síncrona contra duplo clique - verifica imediatamente sem aguardar render
    if (processingDeleteRef.current.has(sessionId)) {
      return
    }
    // Abrir modal de confirmação em vez de window.confirm
    setConfirmAction({ open: true, type: 'delete', sessionId })
  }, [])

  const handleConfirmDelete = useCallback(async (sessionId: number) => {
    setConfirmAction(null)
    processingDeleteRef.current.add(sessionId)

    setDeleteErrorForSession(sessionId, null)
    setDeletingSessionIds((prev) => {
      const next = new Set(prev)
      next.add(sessionId)
      return next
    })
    try {
      await onDelete(sessionId)
      setDeleteSyncFailed((prev) => {
        if (!prev.has(sessionId)) return prev
        const next = new Set(prev)
        next.delete(sessionId)
        return next
      })
      setDeleteErrorForSession(sessionId, null)
    } catch (error: unknown) {
      if (isMutationSyncError(error)) {
        handleDeleteSyncFailure(sessionId, error.message)
      } else if (isHttpError(error) && error.status === 404) {
        // HTTP 404: sessão já não existe - disparar reconciliação
        try {
          await onReconcile()
          setDeleteSyncFailed((prev) => {
            if (!prev.has(sessionId)) return prev
            const next = new Set(prev)
            next.delete(sessionId)
            return next
          })
          setDeleteErrorForSession(sessionId, null)
        } catch {
          // Se a atualização da lista falhar, marcar como sync failed
          handleDeleteSyncFailure(
            sessionId,
            'A sessão foi excluída, mas a lista não pôde ser atualizada. Atualize a listagem para sincronizar.'
          )
        }
      } else if (error instanceof Error) {
        setDeleteErrorForSession(sessionId, error.message)
      }
    } finally {
      processingDeleteRef.current.delete(sessionId)
      setDeletingSessionIds((prev) => {
        if (!prev.has(sessionId)) return prev
        const next = new Set(prev)
        next.delete(sessionId)
        return next
      })
    }
  }, [onDelete, onReconcile, setDeleteErrorForSession, handleDeleteSyncFailure])

  const handleCloseDetail = useCallback(() => {
    setSelectedSessionId(null)
  }, [])

  const filteredSessions = useMemo(() => {
    if (!state.data) return []
    return state.data.filter((session) => {
      if (dataDeFilter && session.dataPlanejada < dataDeFilter) return false
      if (dataAteFilter && session.dataPlanejada > dataAteFilter) return false
      if (!matchesSituacaoFilter(session.situacao, situacaoFilter)) return false
      return true
    })
  }, [state.data, dataDeFilter, dataAteFilter, situacaoFilter])

  const clearFilters = () => {
    setDataDeFilter('')
    setDataAteFilter('')
    setSituacaoFilter('')
  }

  const hasFilters = dataDeFilter || dataAteFilter || situacaoFilter
  const getDemandTitle = (id: number): string =>
    demands.find((demand) => demand.id === id)?.titulo ?? `Demanda acadêmica #${id}`

  const handleTransition = useCallback(async (id: number, transition: StudySessionTransition): Promise<void> => {
    // Abrir modal de confirmação para transições destrutivas
    if (transition === 'cancelar' || transition === 'concluir') {
      setConfirmAction({ open: true, type: 'transition', sessionId: id, transition })
      return
    }
    setTransitioningSessionId(id)
    setTransitionError(null)
    try {
      await onTransition(id, transition)
    } catch (error: unknown) {
      setTransitionError(error instanceof Error ? error.message : 'Não foi possível atualizar a situação da sessão.')
    } finally {
      setTransitioningSessionId(null)
    }
  }, [onTransition])

  const handleConfirmTransition = useCallback(async (sessionId: number, transition: StudySessionTransition) => {
    setConfirmAction(null)
    setTransitioningSessionId(sessionId)
    setTransitionError(null)
    try {
      await onTransition(sessionId, transition)
    } catch (error: unknown) {
      setTransitionError(error instanceof Error ? error.message : 'Não foi possível atualizar a situação da sessão.')
    } finally {
      setTransitioningSessionId(null)
    }
  }, [onTransition])

  return (
    <section className="panel study-sessions-panel" aria-labelledby="study-sessions-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">SESSÕES DE ESTUDO</p>
          <h2 id="study-sessions-title">Sessões de estudo</h2>
          <p className="panel-description">Consulte as sessões planejadas, em andamento, concluídas ou canceladas.</p>
        </div>
        <button className="button button-primary" type="button" onClick={() => setIsCreating(true)}>Nova sessão de estudo</button>
      </div>

      {isCreating && (
        <StudySessionForm
          mode="create"
          demands={demands}
          onLoadTasks={onLoadTasks}
          onSubmit={onCreate}
          onCancel={() => setIsCreating(false)}
          onReconcile={async () => { await onReconcile(); }}
          outcomeUnknown={creationOutcomeUnknown}
          onOutcomeUnknownChange={onCreationOutcomeUnknownChange}
        />
      )}

      <div className="study-sessions-filters" role="group" aria-label="Filtros de sessões de estudo">
        <label className="form-field" htmlFor="filter-data-de">Data inicial
          <input
            id="filter-data-de"
            type="date"
            value={dataDeFilter}
            onChange={(event) => setDataDeFilter(event.target.value)}
          />
        </label>
        <label className="form-field" htmlFor="filter-data-ate">Data final
          <input
            id="filter-data-ate"
            type="date"
            value={dataAteFilter}
            onChange={(event) => setDataAteFilter(event.target.value)}
          />
        </label>
        <label className="form-field" htmlFor="filter-situacao">Filtrar situação
          <select
            id="filter-situacao"
            value={situacaoFilter}
            onChange={(event) => setSituacaoFilter(event.target.value)}
          >
            <option value="">Todas</option>
            {situacaoOptions.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        {hasFilters && (
          <button className="button button-secondary clear-filters-button" type="button" onClick={clearFilters}>
            Limpar filtros
          </button>
        )}
      </div>

      {state.status === 'loading' && !state.data && <p role="status">Carregando sessões de estudo…</p>}
      {state.status === 'error' && !state.data && (
        <StatusMessage
          title="Não foi possível carregar as sessões de estudo"
          description={state.error ?? 'Tente novamente.'}
          onRetry={onRetry}
          variant="danger"
        />
      )}
      {state.status === 'error' && state.data && (
        <StatusMessage
          title="A lista pode estar desatualizada"
          description={state.error ?? 'Tente novamente.'}
          onRetry={onRetry}
          compact
          variant="warning"
        />
      )}
      {state.data && filteredSessions.length === 0 && (
        <EmptyState
          title="Nenhuma sessão de estudo encontrada"
          description={hasFilters ? 'Ajuste os filtros ou aguarde novas sessões serem criadas.' : 'As sessões de estudo aparecerão aqui quando forem cadastradas.'}
          icon="book"
        />
      )}
      {transitionError && transitioningSessionId === null && <p className="form-error" role="alert">{transitionError}</p>}
      {filteredSessions.map((session) => {
        const situacaoPresentation = getSituacaoPresentation(session.situacao)
        return (
          <article className="study-session-card" key={session.id}>
            <div className="study-session-header">
              <div>
                <h3>{session.titulo}</h3>
                <div className="study-session-meta">
                  <span className="study-session-date">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                      <line x1="16" y1="2" x2="16" y2="6" />
                      <line x1="8" y1="2" x2="8" y2="6" />
                      <line x1="3" y1="10" x2="21" y2="10" />
                    </svg>
                    {formatDate(session.dataPlanejada)}
                  </span>
                  <span className="study-session-time">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="12" cy="12" r="10" />
                      <polyline points="12 6 12 12 16 14" />
                    </svg>
                    {formatTime(session.horaInicioPlanejada)} ({formatDuration(session.duracaoPlanejadaMinutos)})
                  </span>
                  {session.duracaoRealMinutos !== null && session.duracaoRealMinutos !== session.duracaoPlanejadaMinutos && (
                    <span className="study-session-real-duration">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                      Real: {formatDuration(session.duracaoRealMinutos)}
                    </span>
                  )}
                </div>
              </div>
              <span className={`study-session-status ${situacaoPresentation.className}`}>
                {situacaoPresentation.label}
              </span>
            </div>

            {session.demandaAcademicaId && (
              <div className="study-session-link">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                  <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                </svg>
                <span><span>Demanda acadêmica #{session.demandaAcademicaId}</span> <strong>{getDemandTitle(session.demandaAcademicaId)}</strong></span>
              </div>
            )}
            {session.tarefaDemandaId && (
              <div className="study-session-link">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 11l3 3L22 4" />
                  <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7" />
                </svg>
                <span>Tarefa #{session.tarefaDemandaId}</span>
              </div>
            )}

            <div className="study-session-actions">
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={() => setSelectedSessionId(session.id)}
                aria-label={`Ver detalhes da sessão ${session.titulo}`}
                aria-haspopup="dialog"
              >
                Ver detalhes
              </button>
              {session.situacao === 0 && (
                <>
                  <button type="button" className="button button-primary button-small"
                  disabled={
                    isTransitioning ||
                    transitioningSessionId !== null ||
                    deleteSyncFailed.has(session.id) ||
                    isUncertain(session.id) ||
                    isDeleteUncertain(session.id) ||
                    isUncertainEdit(session.id)
                  }
                  onClick={() => handleTransition(session.id, 'iniciar')} aria-label={`Iniciar sessão ${session.titulo}`}>
                    {transitioningSessionId === session.id ? 'Iniciando…' : 'Iniciar'}
                  </button>
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    disabled={
                      isTransitioning ||
                      transitioningSessionId !== null ||
                      deleteSyncFailed.has(session.id) ||
                      isUncertain(session.id) ||
                      isDeleteUncertain(session.id) ||
                      isUncertainEdit(session.id)
                    }
                    onClick={() => handleTransition(session.id, 'cancelar')}
                    aria-label={`Cancelar sessão ${session.titulo}`}
                  >
                    Cancelar
                  </button>
                  {deleteSyncFailed.has(session.id) ? (
                    <button
                      type="button"
                      className="button button-secondary button-small"
                      onClick={() => handleRetrySync(session.id)}
                      aria-label={`Atualizar lista de sessões após exclusão de ${session.titulo}`}
                    >
                      Atualizar lista de sessões
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="button button-secondary button-small button-danger"
                      disabled={
                        isTransitioning ||
                        transitioningSessionId !== null ||
                        deletingSessionIds.has(session.id) ||
                        isUncertain(session.id) ||
                        isDeleteUncertain(session.id) ||
                        deleteSyncFailed.has(session.id) ||
                        isUncertainEdit(session.id)
                      }
                      onClick={() => handleDelete(session.id)}
                      aria-label={`Excluir sessão ${session.titulo}`}
                    >
                      {deletingSessionIds.has(session.id) ? 'Excluindo…' : 'Excluir'}
                    </button>
                  )}
                </>
              )}
              {session.situacao === 1 && (
                <>
                  <button type="button" className="button button-primary button-small"
                  disabled={
                    isTransitioning ||
                    transitioningSessionId !== null ||
                    deleteSyncFailed.has(session.id) ||
                    isUncertain(session.id) ||
                    isDeleteUncertain(session.id) ||
                    isUncertainEdit(session.id)
                  }
                  onClick={() => handleTransition(session.id, 'concluir')} aria-label={`Concluir sessão ${session.titulo}`}>
                    {transitioningSessionId === session.id ? 'Concluindo…' : 'Concluir'}
                  </button>
                  <button type="button" className="button button-secondary button-small"
                  disabled={
                    isTransitioning ||
                    transitioningSessionId !== null ||
                    deleteSyncFailed.has(session.id) ||
                    isUncertain(session.id) ||
                    isDeleteUncertain(session.id) ||
                    isUncertainEdit(session.id)
                  }
                  onClick={() => handleTransition(session.id, 'cancelar')} aria-label={`Cancelar sessão ${session.titulo}`}>
                    Cancelar
                  </button>
                </>
              )}
            </div>
            {deleteErrors[session.id] && <p className="form-error" role="alert">{deleteErrors[session.id]}</p>}
          </article>
        )
      })}

      {selectedSessionId !== null && (
        <StudySessionDetail
          key={selectedSessionId}
          sessionId={selectedSessionId}
          onClose={handleCloseDetail}
          demands={demands}
          onLoadTasks={onLoadTasks}
          onUpdate={onUpdate}
          onReconcile={onReconcileEdit}
          onTransition={onTransition}
          onDelete={onDelete}
          isTransitioning={isTransitioning}
          isUncertain={isUncertain}
          isDeleteUncertain={isDeleteUncertain}
          onReconcileDelete={onReconcile}
          getErrorMessage={getErrorMessage}
        />
      )}

      {confirmAction && (
        <SessionConfirmModal
          open={confirmAction.open}
          type={confirmAction.type}
          transition={confirmAction.transition}
          onConfirm={() => {
            if (confirmAction.type === 'delete') {
              handleConfirmDelete(confirmAction.sessionId)
            } else if (confirmAction.transition) {
              handleConfirmTransition(confirmAction.sessionId, confirmAction.transition)
            }
          }}
          onCancel={() => setConfirmAction(null)}
          busy={transitioningSessionId !== null || (confirmAction.type === 'delete' && confirmAction.sessionId !== undefined && deletingSessionIds.has(confirmAction.sessionId))}
        />
      )}
    </section>
  )
}
