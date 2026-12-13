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
  const del = (result, contest = manual) => run(() => result.current.deleteContest(contest))
  async function uncertainDelete(apiGet, apiDelete) {
    const { result } = render({ apiGet, apiDelete })
    await del(result)
    expect(hookState(result)).toMatchObject({ status: 'uncertain', mode: 'delete', contestId: 10 })
    return result
  }
  it('exclusão confirmada e 404 resolvem sem repetir; erro conhecido não cria pendência', async () => {
    const apiGet = mockResolvedValue([]); const apiDelete = mockResolvedValue(undefined)
    const { result } = render({ apiGet, apiDelete })
    expect((await del(result)).error).toBeUndefined()
    expect(apiDelete).toHaveBeenCalledWith('/api/concursos/10'); expectCalledOnce(apiDelete)
    expect(apiGet).toHaveBeenCalledWith('/api/concursos')
    expect(hookState(result)).toMatchObject({ status: 'deleted', contestId: 10 })
    const delete404 = mockRejectedValue(new HttpError('Não encontrado.', 404))
    const semRegistro = render({ apiGet: mockResolvedValue([]), apiDelete: delete404 }).result
    expect((await del(semRegistro)).error).toBeUndefined()
    expectCalledOnce(delete404)
    expect(hookState(semRegistro)).toMatchObject({ status: 'deleted', contestId: 10 })
    const delete400 = vi.fn().mockRejectedValueOnce(new HttpError('Inválido.', 400))
      .mockResolvedValueOnce(undefined)
    const conhecido = render({ apiGet: mockResolvedValue([]), apiDelete: delete400 }).result
    expect((await del(conhecido)).error.status).toBe(400)
    expect(hookState(conhecido)).toMatchObject({ status: 'error', mode: 'delete' })
    expect((await del(conhecido)).error).toBeUndefined()
    expect(delete400).toHaveBeenCalledTimes(2)
  })
  it.each([['rede', new TypeError('Failed to fetch')], ['408', new HttpError('x', 408)],
    ['429', new HttpError('x', 429)], ['5xx', new HttpError('x', 503)]])(
    'exclusão incerta (%s) não repete, bloqueia mutações e reconcilia com GET 404',
    async (_label, failure) => {
      const apiDelete = mockRejectedValue(failure)
      const apiGet = vi.fn().mockRejectedValueOnce(new HttpError('Não encontrado.', 404))
        .mockResolvedValueOnce([])
      const result = await uncertainDelete(apiGet, apiDelete)
      await blocked(del(result)); await blocked(create(result)); await blocked(update(result))
      expectCalledOnce(apiDelete)
      expect(await reconcile(result)).toEqual({ value: null })
      expect(apiGet).toHaveBeenCalledWith('/api/concursos/10')
      expectCalledOnce(apiDelete)
      expect(hookState(result)).toMatchObject({ status: 'deleted', contestId: 10 })
    })
  it('reconciliação 200 apresenta dados atuais; manter e excluir novamente consultam antes', async () => {
    const apiDelete = vi.fn().mockRejectedValueOnce(new TypeError('x'))
    const apiGet = mockResolvedValue(manual)
    const manter = await uncertainDelete(apiGet, apiDelete)
    await reconcile(manter)
    expect(hookState(manter).current).toEqual(manual)
    const getsAntes = apiGet.mock.calls.length
    expect(await run(() => manter.current.keepAfterUncertainDelete())).toEqual({ value: true })
    expect(apiGet.mock.calls.length).toBe(getsAntes + 1)
    expectCalledOnce(apiDelete)
    expect(hookState(manter)).toMatchObject({ status: 'reconciled', contest: manual })
    const deleteAgain = vi.fn().mockRejectedValueOnce(new TypeError('x'))
      .mockResolvedValueOnce(undefined)
    const getAgain = vi.fn().mockResolvedValueOnce(manual).mockResolvedValueOnce(manual)
      .mockResolvedValueOnce([])
    const excluir = await uncertainDelete(getAgain, deleteAgain)
    await reconcile(excluir)
    expect(await run(() => excluir.current.deleteAgainAfterUncertain())).toEqual({ value: true })
    expect(getAgain.mock.calls.map(([path]) => path))
      .toEqual(['/api/concursos/10', '/api/concursos/10', '/api/concursos'])
    expect(deleteAgain).toHaveBeenCalledTimes(2)
    expect(hookState(excluir)).toMatchObject({ status: 'deleted', contestId: 10 })
  })
  it('reconfirmação 404 resolve sem DELETE; falha invalida dados e exige nova consulta', async () => {
    const apiDelete = vi.fn().mockRejectedValueOnce(new TypeError('x'))
    const apiGet = vi.fn().mockResolvedValueOnce(manual)
      .mockRejectedValueOnce(new HttpError('Não encontrado.', 404)).mockResolvedValueOnce([])
    const result = await uncertainDelete(apiGet, apiDelete)
    await reconcile(result)
    expect(await run(() => result.current.deleteAgainAfterUncertain())).toEqual({ value: true })
    expectCalledOnce(apiDelete)
    expect(hookState(result)).toMatchObject({ status: 'deleted', contestId: 10 })
    const deleteFalha = vi.fn().mockRejectedValueOnce(new TypeError('x'))
      .mockRejectedValueOnce(new HttpError('x', 503))
    const getFalha = vi.fn().mockResolvedValueOnce(manual).mockResolvedValueOnce(manual)
      .mockResolvedValueOnce(manual)
    const falha = await uncertainDelete(getFalha, deleteFalha)
    await reconcile(falha)
    expect(await run(() => falha.current.deleteAgainAfterUncertain())).toEqual({ value: false })
    expect(deleteFalha).toHaveBeenCalledTimes(2)
    expect(hookState(falha)).toMatchObject({ status: 'uncertain', mode: 'delete' })
    expect(hookState(falha).current).toBeUndefined()
    expect((await run(() => falha.current.keepAfterUncertainDelete())).error.message)
      .toMatch(/consulte/i)
    await reconcile(falha)
    expect(hookState(falha).current).toEqual(manual)
    const getConsultaFalha = vi.fn().mockResolvedValueOnce(manual)
      .mockRejectedValueOnce(new TypeError('sem rede'))
    const consulta = await uncertainDelete(getConsultaFalha,
      mockRejectedValue(new TypeError('x')))
    await reconcile(consulta)
    expect(hookState(consulta).current).toEqual(manual)
    expect((await reconcile(consulta)).error).toBeTruthy()
    expect(hookState(consulta).current).toBeUndefined()
    expect(hookState(consulta).reconciliationError).toBeTruthy()
  })
  it('lista falha após exclusão confirmada gera MutationSyncError sem repetir DELETE', async () => {
    const apiDelete = mockResolvedValue(undefined)
    const apiGet = vi.fn().mockRejectedValueOnce(new Error('Falha ao atualizar'))
      .mockResolvedValueOnce([]); const apiPost = mockResolvedValue(manual)
    const { result } = render({ apiGet, apiDelete, apiPost })
    const outcome = await del(result)
    expect(outcome.error.name).toBe('MutationSyncError')
    expectCalledOnce(apiDelete)
    expect(hookState(result)).toMatchObject({ status: 'sync-failed', mode: 'delete', contestId: 10 })
    expect(await create(result)).toEqual({ value: manual })
  })
  it('DELETE em andamento bloqueia outra mutação', async () => {
    const [deletePromise, resolveDelete] = gate()
    const apiDelete = vi.fn(() => deletePromise)
    const { result } = render({ apiGet: mockResolvedValue([]), apiDelete })
    let first
    await act(async () => { first = result.current.deleteContest(manual)
      await waitFor(() => expectCalledOnce(apiDelete)) })
    expect((await del(result)).error.message).toMatch(/em andamento/i)
    expect((await create(result)).error.message).toMatch(/em andamento/i)
    expectCalledOnce(apiDelete)
    await act(async () => { resolveDelete(undefined); await first })
    expect(hookState(result)).toMatchObject({ status: 'deleted', contestId: 10 })
  })

  it('exclusão incerta não encerra acompanhamento sem decisão; manter com 404 e sync na reconciliação', async () => {
    const apiDelete = vi.fn().mockRejectedValueOnce(new TypeError('x'))
    const apiGet = vi.fn().mockResolvedValueOnce(manual)
      .mockRejectedValueOnce(new HttpError('Não encontrado.', 404)).mockResolvedValueOnce([])
    const result = await uncertainDelete(apiGet, apiDelete)
    expect(stop(result)).toBe(false)
    expect(hookState(result)).toMatchObject({ status: 'uncertain', mode: 'delete' })
    await reconcile(result)
    expect(await run(() => result.current.keepAfterUncertainDelete())).toEqual({ value: true })
    expectCalledOnce(apiDelete)
    expect(hookState(result)).toMatchObject({ status: 'deleted', contestId: 10 })
    const getSync = vi.fn().mockRejectedValueOnce(new HttpError('Não encontrado.', 404))
      .mockRejectedValueOnce(new Error('Falha ao atualizar'))
    const sync = await uncertainDelete(getSync, mockRejectedValue(new TypeError('x')))
    const outcome = await reconcile(sync)
    expect(outcome.error.name).toBe('MutationSyncError')
    expect(hookState(sync)).toMatchObject({ status: 'sync-failed', mode: 'delete', contestId: 10 })
  })

})
