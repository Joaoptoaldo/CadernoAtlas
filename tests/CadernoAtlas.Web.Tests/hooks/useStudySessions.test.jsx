import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useStudySessions } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessions'

const getErrorMessage = (error, fallback) => (error instanceof Error ? error.message : fallback)
const item = (id, titulo) => ({ id, titulo, situacao: 0 })

describe('useStudySessions', () => {
  it('carrega a lista (inclusive vazia) e expõe erro da consulta', async () => {
    const okGet = vi.fn().mockResolvedValue([item(1, 'Anatomia'), item(2, 'Exercícios')])
    const ok = renderHook(() => useStudySessions({ apiGet: okGet, getErrorMessage }))
    await waitFor(() => expect(ok.result.current.sessionsState.status).toBe('success'))
    expect(ok.result.current.sessionsState.data.map((s) => s.titulo)).toEqual(['Anatomia', 'Exercícios'])

    const emptyGet = vi.fn().mockResolvedValue([])
    const empty = renderHook(() => useStudySessions({ apiGet: emptyGet, getErrorMessage }))
    await waitFor(() => expect(empty.result.current.sessionsState).toMatchObject({ status: 'success', data: [] }))

    const failingGet = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    const failing = renderHook(() => useStudySessions({ apiGet: failingGet, getErrorMessage }))
    await waitFor(() => expect(failing.result.current.sessionsState.status).toBe('error'))
    expect(failing.result.current.sessionsState.error).toBe('Failed to fetch')
  })

  it('aplica filtros na URL e reconcilia sob demanda com nova consulta', async () => {
    const apiGet = vi.fn().mockResolvedValue([item(1, 'Sessão 1')])
    const { result } = renderHook(() => useStudySessions({ apiGet, getErrorMessage }))
    await waitFor(() => expect(result.current.sessionsState.status).toBe('success'))

    result.current.loadStudySessions({ dataDe: '2026-11-10', dataAte: '2026-11-15', situacao: 'Planejada' })
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2))
    expect(apiGet.mock.calls[1][0]).toContain('dataDe=2026-11-10')
    expect(apiGet.mock.calls[1][0]).toContain('dataAte=2026-11-15')
    expect(apiGet.mock.calls[1][0]).toContain('situacao=Planejada')

    const data = await act(async () => result.current.reconcileStudySessions())
    expect(data).toEqual([item(1, 'Sessão 1')])
    expect(apiGet).toHaveBeenCalledTimes(3)
  })

  it('aborta ao desmontar e ignora resultado de cliente anterior', async () => {
    const pending = vi.fn(() => new Promise(() => {}))
    const first = renderHook(() => useStudySessions({ apiGet: pending, getErrorMessage }))
    const signal = pending.mock.calls[0][1]
    expect(signal).toBeInstanceOf(AbortSignal)
    first.unmount()
    expect(signal.aborted).toBe(true)

    let resolveOld
    const oldApiGet = vi.fn(() => new Promise((resolve) => { resolveOld = resolve }))
    const newApiGet = vi.fn().mockResolvedValue([item(2, 'Atual')])
    const { result, rerender } = renderHook(
      ({ apiGet }) => useStudySessions({ apiGet, getErrorMessage }),
      { initialProps: { apiGet: oldApiGet } },
    )
    rerender({ apiGet: newApiGet })
    await waitFor(() => expect(result.current.sessionsState.data?.[0]?.titulo).toBe('Atual'))
    await act(async () => { resolveOld([item(1, 'Obsoleta')]) })
    expect(result.current.sessionsState.data[0].titulo).toBe('Atual')
  })
})
