import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, screen, within } from '@testing-library/react'
import { useStudySessionMutations } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionMutations'
import { btn, clearUncertain, confirm, openDetails, openSessions, session, setup } from './helpers.jsx'
describe('Sessões de estudo — Reconciliação', () => {
  it('consulta 200 com falha ao atualizar a lista informa que a sessão ainda existe', async () => {
    const target = session({ titulo: 'Ainda existe' })
    const current = { ...target, situacao: 1 }
    const { fetchMock, user } = setup({ studySessions: [target], studySessionDeleteNetworkFailures: 1,
      studySessionDetailsQueues: { 1: [target, current] }, studySessionListQueues: {
        '/api/sessoes-estudo': [{ data: [target] }, { error: new TypeError('Failed to fetch') }, { data: [current] }],
      }, })
    await openSessions(user, target.titulo)
    const modal = await openDetails(user, target.titulo)
    await user.click(btn('Excluir sessão', modal))
    await confirm(user, /Excluir sessão de estudo/i, 'Excluir')
    expect(await screen.findByText(/resultado da exclusão é incerto/)).toBeInTheDocument()
    await user.click(btn('Consultar sessão antes de tentar novamente', modal))
    expect(await screen.findByText(/A sessão ainda existe, mas a lista não pôde ser atualizada/)).toBeInTheDocument()
    expect(screen.queryByText(/exclusão foi confirmada/)).not.toBeInTheDocument()
    await user.click(btn('Atualizar lista de sessões'))
    expect(await within(modal).findByText('Em andamento', { selector: '.study-session-status' })).toBeInTheDocument()
    expect(screen.queryByText(/A sessão ainda existe/)).not.toBeInTheDocument()
    expect(fetchMock.getStudySessionDeleteRequests()).toBe(1)
  })

  const editRequest = { titulo: 'Edição pendente', dataPlanejada: '2026-11-13', horaInicioPlanejada: '14:00',
    duracaoPlanejadaMinutos: 60, demandaAcademicaId: null, tarefaDemandaId: null, observacoes: null, }
  const pending = { transicao: ['cadernoatlas:uncertain-session-transitions',
      { sessionId: 1, transition: 'iniciar', expectedStatus: 1 }],
    exclusao: ['cadernoatlas:uncertain-session-deletions', { sessionId: 1 }],
    edicao: ['cadernoatlas:uncertain-session-edits', { sessionId: 1, request: editRequest }], }

  it.each([ ['transicao', 'transitionSession', 'transição não reconciliada'],
    ['exclusao', 'transitionSession', 'exclusão não reconciliada'],
    ['edicao', 'updateSession', 'edição não reconciliada'],
    ['edicao', 'transitionSession', 'edição não reconciliada'],
    ['edicao', 'deleteSession', 'edição não reconciliada'],
  ])('pendência de %s faz %s rejeitar sem adquirir lock nem mutar', async (kind, method, message) => {
    clearUncertain()
    const [key, record] = pending[kind]
    sessionStorage.setItem(key, JSON.stringify([{ ...record, timestamp: Date.now() }]))
    const locks = { confirmationInProgressRef: { current: false }, dataMutationInProgressRef: { current: false },
      studySessionMutationInProgressRef: { current: false },
      setStudySessionMutationInProgress: vi.fn(), setDataMutationInProgress: vi.fn(), }
    const { result } = renderHook(() => useStudySessionMutations({
      refresh: vi.fn().mockResolvedValue(undefined), invalidatePreview: vi.fn(), concurrencyLocks: locks, }))
    const call = method === 'transitionSession'
      ? () => result.current.transitionSession(1, 'iniciar')
      : method === 'updateSession'
        ? () => result.current.updateSession(1, editRequest)
        : () => result.current.deleteSession(1)
    await expect(act(async () => { await call() })).rejects.toThrow(message)
    expect(locks.setStudySessionMutationInProgress).not.toHaveBeenCalled()
  })
})
