import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useContestManagement } from '../../../src/CadernoAtlas.Web/src/features/contest-management/useContestManagement'
import { useContestManagementMutations } from '../../../src/CadernoAtlas.Web/src/features/contest-management/useContestManagementMutations'
import { runHookAction as run, expectCalledOnce, expectNotCalled, hookState, gate, contestPayload, mockResolvedValue, mockRejectedValue } from '../helpers/ui.js'
describe('useContestManagement (lista)', () => {
  it('só consulta ao ativar; erro com retry preservando dados', async () => {
    const concursos = [{ id: 1 }, { id: 2 }]
    const apiGet = vi.fn().mockRejectedValueOnce(new Error('Falha de rede'))
      .mockResolvedValueOnce(concursos).mockRejectedValueOnce(new Error('Falha ao atualizar'))
    const { result, rerender } = renderHook(({ a }) => useContestManagement({ active: a, apiGet }),
      { initialProps: { a: false } })
    expectNotCalled(apiGet)
    rerender({ a: true })
    await waitFor(() => expect(hookState(result)).toMatchObject({ status: 'error' }))
    act(() => result.current.retry())
    await waitFor(() => expect(hookState(result)).toMatchObject({ status: 'success' }))
    act(() => result.current.retry())
    await waitFor(() => expect(hookState(result)).toMatchObject({ status: 'error', data: concursos }))
  })
})
describe('useContestManagementMutations', () => {
  const request = contestPayload({ banca: 'B', numeroEdital: '01', dataPublicacao: '2026-12-01' })
  const manual = { id: 10, ...request, origensExternas: [] }
  const imported = { id: 20, ...request, origensExternas: [{ codigoFonte: 'vagalix' }] }
  const render = (options) => renderHook(() => useContestManagementMutations(options))
  async function uncertainCreate(found) {
    const apiGet = vi.fn().mockResolvedValueOnce([]).mockResolvedValue(found)
    const apiPost = mockRejectedValue(new TypeError('Failed to fetch'))
    const { result } = render({ apiGet, apiPost })
    await create(result)
    return { result, apiGet, apiPost }
  }
  const stop = (result) => { let stopped
    act(() => { stopped = result.current.stopTrackingUncertainMutation() }); return stopped }
  const create = (result) => run(() => result.current.createContest(request))
  const update = (result) => run(() => result.current.updateContest(20, request))
  const reconcile = (result) => run(() => result.current.reconcile())
  const callCounts = (...mocks) => mocks.map((mock) => mock.mock.calls.length)
  const blocked = async (outcome) =>
    expect((await outcome).error.message).toMatch(/reconcilie/i)
  it('consulta antes de cadastrar, falha não envia POST e duplicidade é bloqueada', async () => {
    const apiGet = mockResolvedValue([]); const apiPost = mockResolvedValue(manual)
    const { result } = render({ apiGet, apiPost })
    expect(await create(result)).toEqual({ value: manual })
    expect(apiPost).toHaveBeenCalledWith('/api/concursos', request)
    const blockedPost = vi.fn()
    const falha = render({ apiGet: mockRejectedValue(new Error('Falha ao consultar')),
      apiPost: blockedPost }).result
    expect((await create(falha)).error).toBeTruthy()
    expectNotCalled(blockedPost)
    const [postPromise, resolvePost] = gate(); const pendingPost = vi.fn(() => postPromise)
    const pending = render({ apiGet: mockResolvedValue([]), apiPost: pendingPost }).result
    let first
    await act(async () => { first = pending.current.createContest(request)
      await waitFor(() => expectCalledOnce(pendingPost)) })
    expect((await create(pending)).error.message).toMatch(/em andamento/i)
    expectCalledOnce(pendingPost)
    await act(async () => { resolvePost(manual); await first })
  })
  it.each([['único compatível', [manual]], ['nenhum', []], ['vários', [manual, { ...manual, id: 11 }]]])(
    'incerto com %s: só o único resolve, com aceite explícito e sem repetir POST',
    async (_label, found) => {
      const { result, apiGet, apiPost } = await uncertainCreate(found)
      expect(await reconcile(result)).toEqual({ value: null })
      expect(hookState(result).possibleMatch ?? null).toEqual(found.length === 1 ? manual : null)
      if (found.length > 1) expect(hookState(result).message).toMatch(/vários cadastros/i)
      await blocked(create(result))
      expectCalledOnce(apiPost)
      if (found.length === 1) {
        act(() => result.current.acceptPossibleMatch())
        expect(hookState(result)).toMatchObject({ status: 'reconciled', contest: manual })
        return
      }
      const calls = callCounts(apiGet, apiPost)
      expect(stop(result)).toBe(true)
      expect(callCounts(apiGet, apiPost)).toEqual(calls)
      apiPost.mockResolvedValueOnce(manual)
      expect(await create(result)).toEqual({ value: manual })
    })
  it('edição: PUT sem origens, reconciliar durante bloqueado, incerta/divergente, encerrar e 404', async () => {
    const [putPromise, resolvePut] = gate(); const getEdicao = vi.fn()
    const apiPut = vi.fn(() => putPromise)
    const { result } = render({ apiGet: getEdicao, apiPut })
    let updatePromise
    await act(async () => { updatePromise = result.current.updateContest(20, request)
      await waitFor(() => expectCalledOnce(apiPut)) })
    expect((await reconcile(result)).error.message).toMatch(/antes de reconciliar/)
    expectNotCalled(getEdicao)
    await act(async () => { resolvePut(imported); await updatePromise })
    expect(await updatePromise).toBe(imported)
    expect(apiPut.mock.calls[0]).toEqual(['/api/concursos/20', request])
    const putIncerto = mockRejectedValue(new TypeError('x'))
    const apiGet = mockResolvedValue(imported)
    const uncertain = render({ apiGet, apiPut: putIncerto }).result
    await update(uncertain)
    expect(await reconcile(uncertain)).toEqual({ value: imported })
    expect(apiGet).toHaveBeenCalledWith('/api/concursos/20'); expectCalledOnce(putIncerto)
    const put404 = mockRejectedValue(new HttpError('Não encontrado.', 404))
    const semRegistro = render({ apiPut: put404 }).result
    await update(semRegistro)
    expect(hookState(semRegistro)).toMatchObject({ status: 'not-found' })
    await update(semRegistro)
    expect(put404).toHaveBeenCalledTimes(2)
    const getDivergente = mockResolvedValue({ ...imported, nome: 'Nome anterior' })
    const putDivergente = vi.fn().mockRejectedValueOnce(new TypeError('x')).mockResolvedValueOnce(imported)
    const divergente = render({ apiGet: getDivergente, apiPut: putDivergente }).result
    await update(divergente)
    await reconcile(divergente)
    await blocked(update(divergente))
    expectCalledOnce(putDivergente)
    const calls = callCounts(getDivergente, putDivergente)
    expect(stop(divergente)).toBe(true)
    expect(callCounts(getDivergente, putDivergente)).toEqual(calls)
    expect(await update(divergente)).toEqual({ value: imported })
  })
})
