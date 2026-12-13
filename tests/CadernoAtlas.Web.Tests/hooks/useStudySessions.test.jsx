import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useStudySessions } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessions'

const getErrorMessage = (error, fallback) => (error instanceof Error ? error.message : fallback)
const item = (id, titulo) => ({ id, titulo })
const renderSessions = (apiGet) => renderHook(() => useStudySessions({ apiGet, getErrorMessage }))

describe('useStudySessions', () => {
  it('aplica filtros na URL e reconcilia sob demanda', async () => {
    const apiGet = vi.fn().mockResolvedValue([item(1, 'Sessão 1')])
    const { result } = renderSessions(apiGet)
    await waitFor(() => expect(result.current.sessionsState.status).toBe('success'))
    result.current.loadStudySessions({ dataDe: '2026-11-10', dataAte: '2026-11-15', situacao: 'Planejada' })
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))
    expect(apiGet.mock.calls[1][0]).toContain('dataDe=2026-11-10')
    expect(apiGet.mock.calls[1][0]).toContain('situacao=Planejada')
    await act(async () => result.current.reconcileStudySessions())
    expect(apiGet).toHaveBeenCalledTimes(3)
  })

  it('aborta ao desmontar e ignora resultado de cliente anterior', async () => {
    const pending = vi.fn(() => new Promise(() => {}))
    const first = renderSessions(pending)
    const signal = pending.mock.calls[0][1]
    first.unmount()
    expect(signal.aborted).toBe(true)

    let resolveOld
    const oldApiGet = vi.fn(() => new Promise((resolve) => { resolveOld = resolve }))
    const { result, rerender } = renderHook(
      ({ apiGet }) => useStudySessions({ apiGet, getErrorMessage }), { initialProps: { apiGet: oldApiGet } })
    rerender({ apiGet: vi.fn().mockResolvedValue([item(2, 'Atual')]) })
    await waitFor(() => expect(result.current.sessionsState.data?.[0]?.titulo).toBe('Atual'))
    await act(async () => { resolveOld([item(1, 'Obsoleta')]) })
    expect(result.current.sessionsState.data[0].titulo).toBe('Atual')
  })
})
