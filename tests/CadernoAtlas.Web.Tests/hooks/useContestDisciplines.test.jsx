import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useContestDisciplines as useDisciplines } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplines'

afterEach(() => vi.clearAllMocks())
const L = '/api/concursos/10/disciplinas'
const D = ['Constitucional', 'Português']
  .map((nome, i) => ({ id: i + 1, concursoId: 10, nome, ordem: i }))
const setup = (get, concursoId = 10, active = true) =>
  renderHook(() => useDisciplines({ concursoId, active, apiGet: get })).result
const st = (r) => r.current.state
const until = (r, status) => waitFor(() => expect(st(r).status).toBe(status))
const retry = (r) => act(() => r.current.retry())
// GET pendente: guarda path/signal/resolve de cada chamada.
const deferredGet = () => {
  const pending = []; const get = vi.fn((path, signal) => new Promise((resolve) => pending.push({ path, signal, resolve })))
  return { get, pending }
}
describe('useContestDisciplines', () => {
  // Linhas: nome, resposta, status, data, error, [concursoId, active] opcional.
  it.each([
    ['não consulta: sem concurso selecionado', undefined, 'loading', null, null, [null, true]],
    ['não consulta: visão inativa', undefined, 'loading', null, null, [10, false]],
    ['consulta o concurso selecionado', D, 'success', D, null],
    ['lista vazia', [], 'success', [], null],
    ['erro de consulta', new Error('Falha de rede'), 'error', null, 'Falha de rede'],
    ['concurso inexistente é erro, não lista vazia', new HttpError('Concurso não encontrado.', 404), 'error', null,
      'O concurso selecionado não foi encontrado. Verifique a lista de concursos e tente novamente.'],
    ['resposta que não é lista é rejeitada', null, 'error', null, 'A API retornou uma lista inválida de disciplinas.'],
  ])('%s', async (_n, response, status, data, error, args) => {
    const get = vi.fn(() => (response instanceof Error ? Promise.reject(response) : Promise.resolve(response))); const r = setup(get, ...(args ?? []))
    expect(st(r).status).toBe('loading')
    if (status === 'loading') { expect(get).not.toHaveBeenCalled(); expect(st(r).data).toBeNull(); return }
    await until(r, status); expect(get).toHaveBeenCalledWith(L, expect.any(AbortSignal)); expect(st(r).data).toEqual(data); expect(st(r).error).toBe(error)
  })
  it('retry preserva dados; troca aborta/ignora tardia; retry/desmontar abortam', async () => {
    let rejectRefresh; const get = vi.fn().mockRejectedValueOnce(new Error('Falha de rede')).mockResolvedValueOnce(D)
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectRefresh = reject })).mockResolvedValueOnce([])
    const r = setup(get); await until(r, 'error'); retry(r); expect(st(r).status).toBe('loading'); await until(r, 'success'); expect(st(r).data).toEqual(D)
    retry(r); expect(st(r)).toMatchObject({ status: 'loading', data: D }); await act(async () => { rejectRefresh(new Error('Falha ao atualizar')) })
    expect(st(r)).toMatchObject({ status: 'error', data: D, error: 'Falha ao atualizar' }); retry(r); await until(r, 'success')
    expect(get).toHaveBeenCalledTimes(4); expect(st(r).data).toEqual([]); const other = [{ id: 4, concursoId: 20, nome: 'Administrativo', ordem: 0 }]
    const { get: get2, pending } = deferredGet()
    const { result: r2, rerender, unmount } = renderHook(
      ({ concursoId }) => useDisciplines({ concursoId, active: true, apiGet: get2 }),
      { initialProps: { concursoId: 10 } },
    )
    await act(async () => { pending[0].resolve(D) }); await until(r2, 'success'); expect(st(r2).data).toEqual(D)
    rerender({ concursoId: 20 })
    expect(st(r2)).toMatchObject({ status: 'loading', data: null }); expect(pending[1].path).toBe('/api/concursos/20/disciplinas')
    rerender({ concursoId: 10 }); expect(pending[1].signal.aborted).toBe(true)
    await act(async () => { pending[2].resolve(D) }); await until(r2, 'success')
    await act(async () => { pending[1].resolve(other) }) // tardia não sobrescreve
    expect(st(r2).data).toEqual(D)
    unmount(); expect(pending[2].signal.aborted).toBe(true)
    // Retry aborta a anterior e ignora a resposta dela.
    const second = deferredGet(); const view = renderHook(() => useDisciplines({ concursoId: 10, active: true, apiGet: second.get }))
    retry(view.result); expect(second.pending[0].signal.aborted).toBe(true)
    await act(async () => { second.pending[1].resolve([]) }); await until(view.result, 'success')
    await act(async () => { second.pending[0].resolve(D) }); expect(st(view.result).data).toEqual([])
    view.unmount(); expect(second.pending[1].signal.aborted).toBe(true)
  })
})
