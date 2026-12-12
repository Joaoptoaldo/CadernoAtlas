import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useContestManagement } from '../../../src/CadernoAtlas.Web/src/features/contest-management/useContestManagement'
import { useContestManagementMutations } from '../../../src/CadernoAtlas.Web/src/features/contest-management/useContestManagementMutations'
async function run(action) {
  let outcome
  await act(async () => { outcome = await action().then((value) => ({ value }), (error) => ({ error })) })
  return outcome
}
describe('useContestManagement (lista)', () => {
  const concursos = [{ id: 1, origensExternas: [] }, { id: 2, origensExternas: [{ codigoFonte: 'vagalix', identificadorExterno: 'x' }] }]
  const render = (apiGet, active = true) => renderHook(({ a }) => useContestManagement({ active: a, apiGet }), { initialProps: { a: active } })
  it('só consulta ao ativar: loading -> success', async () => {
    const apiGet = vi.fn().mockResolvedValue(concursos)
    const { result, rerender } = render(apiGet, false)
    expect(apiGet).not.toHaveBeenCalled()
    rerender({ a: true }); expect(result.current.state.status).toBe('loading')
    await waitFor(() => expect(result.current.state).toMatchObject({ status: 'success', data: concursos }))
    expect(apiGet).toHaveBeenCalledWith('/api/concursos', expect.any(AbortSignal))
  })
  it('aborta ao desativar/desmontar', () => {
    for (const end of ['rerender', 'unmount']) {
      let signal; const hook = render(vi.fn((_p, s) => { signal = s; return new Promise(() => {}) }))
      if (end === 'rerender') hook.rerender({ a: false }); else hook.unmount()
      expect(signal.aborted).toBe(true)
    }
  })
  it('erro -> retry; atualização preserva dados mesmo falhando', async () => {
    const apiGet = vi.fn().mockRejectedValueOnce(new Error('Falha de rede'))
      .mockResolvedValueOnce(concursos).mockRejectedValueOnce(new Error('Falha ao atualizar'))
    const { result } = render(apiGet)
    await waitFor(() => expect(result.current.state).toMatchObject({ status: 'error', error: 'Falha de rede' }))
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.state.status).toBe('success'))
    act(() => result.current.retry())
    expect(result.current.state).toMatchObject({ status: 'loading', data: concursos })
    await waitFor(() => expect(result.current.state).toMatchObject({ status: 'error', data: concursos }))
  })
  it('rejeita não-lista e ignora resposta obsoleta', async () => {
    const bad = render(vi.fn().mockResolvedValue(null)).result
    await waitFor(() => expect(bad.current.state).toMatchObject({ status: 'error', error: 'A API retornou uma lista inválida de concursos.' }))
    let resolveFirst
    const apiGet = vi.fn().mockImplementationOnce(() => new Promise((r) => { resolveFirst = r })).mockResolvedValueOnce([])
    const { result } = render(apiGet)
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.state).toMatchObject({ status: 'success', data: [] }))
    await act(async () => resolveFirst(concursos))
    expect(result.current.state.data).toEqual([])
  })
})
describe('useContestManagementMutations', () => {
  const request = { nome: 'Concurso Exemplo', orgao: 'Prefeitura Exemplo', banca: 'Banca Exemplo', numeroEdital: '01/2027', dataPublicacao: '2026-12-01', dataProva: '2027-03-15' }
  const manual = { id: 10, ...request, origensExternas: [] }
  const imported = { id: 20, ...request, origensExternas: [{ codigoFonte: 'vagalix', identificadorExterno: 'concurso-2027', nomeFonte: 'Vagalix', licenca: 'CC BY 4.0', atribuicao: 'Dados da fonte.' }] }
  const render = (options) => renderHook(() => useContestManagementMutations(options))
  async function uncertainCreate(found) {
    const apiGet = vi.fn().mockResolvedValueOnce([]).mockResolvedValue(found)
    const apiPost = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    const { result } = render({ apiGet, apiPost })
    await run(() => result.current.createContest(request))
    expect(result.current.state).toMatchObject({ status: 'uncertain', mode: 'create' })
    return { result, apiGet, apiPost }
  }
  it('cadastra após consultar lista; consulta inicial falhando não envia POST', async () => {
    const apiGet = vi.fn().mockResolvedValue([]); const apiPost = vi.fn().mockResolvedValue(manual)
    const { result } = render({ apiGet, apiPost })
    expect(await run(() => result.current.createContest(request))).toEqual({ value: manual })
    expect(apiGet).toHaveBeenCalledWith('/api/concursos')
    expect(apiPost).toHaveBeenCalledWith('/api/concursos', request)
    expect(result.current.state).toEqual({ status: 'success', mode: 'create', contest: manual })
    const blockedPost = vi.fn()
    const blocked = render({ apiGet: vi.fn().mockRejectedValue(new Error('Falha ao consultar')), apiPost: blockedPost }).result
    expect((await run(() => blocked.current.createContest(request))).error.message).toBe('Falha ao consultar')
    expect(blockedPost).not.toHaveBeenCalled()
    expect(blocked.current.state).toMatchObject({ status: 'error', mode: 'create' })
  })
  it('incerto com único compatível exige aceite explícito, sem repetir POST', async () => {
    const { result, apiPost } = await uncertainCreate([manual])
    expect(await run(() => result.current.reconcile())).toEqual({ value: null })
    expect(result.current.state).toMatchObject({ status: 'uncertain', possibleMatch: manual })
    expect(result.current.state.message).toMatch(/não é possível confirmar/i)
    expect((await run(() => result.current.createContest(request))).error.message).toMatch(/reconcilie a operação anterior/i)
    let accepted; act(() => { accepted = result.current.acceptPossibleMatch() })
    expect(accepted).toEqual(manual)
    expect(result.current.state).toMatchObject({ status: 'reconciled', contest: manual })
    expect(result.current.acceptPossibleMatch()).toBeNull()
    expect((await run(() => result.current.reconcile())).error.message).toBe('Não existe uma operação pendente de reconciliação.')
    expect(apiPost).toHaveBeenCalledTimes(1)
  })
  it.each([['nenhum', []], ['vários (não identifica sozinho)', [manual, { ...manual, id: 11 }]]])(
    'incerto com %s correspondente(s) permanece incerto', async (_l, found) => {
      const { result, apiPost } = await uncertainCreate(found)
      expect(await run(() => result.current.reconcile())).toEqual({ value: null })
      expect(result.current.state.status).toBe('uncertain')
      expect(result.current.state.possibleMatch ?? null).toBeNull()
      if (found.length > 1) expect(result.current.state.message).toMatch(/vários cadastros/i)
      expect((await run(() => result.current.createContest(request))).error.message).toMatch(/reconcilie/i)
      expect(apiPost).toHaveBeenCalledTimes(1)
    })
  it('encerrar acompanhamento do cadastro não chama API e libera novo', async () => {
    const apiGet = vi.fn().mockResolvedValue([])
    const apiPost = vi.fn().mockRejectedValueOnce(new TypeError('x')).mockResolvedValueOnce(manual)
    const { result } = render({ apiGet, apiPost })
    await run(() => result.current.createContest(request)); await run(() => result.current.reconcile())
    const calls = [apiGet.mock.calls.length, apiPost.mock.calls.length]
    let stopped; act(() => { stopped = result.current.stopTrackingUncertainMutation() })
    expect(stopped).toBe(true); expect(result.current.state).toEqual({ status: 'idle' })
    expect([apiGet.mock.calls.length, apiPost.mock.calls.length]).toEqual(calls)
    expect(await run(() => result.current.createContest(request))).toEqual({ value: manual })
  })
  it('bloqueia duplicidade em andamento e reconciliar durante edição', async () => {
    let resolvePost; const apiPost = vi.fn(() => new Promise((r) => { resolvePost = r }))
    const { result } = render({ apiGet: vi.fn().mockResolvedValue([]), apiPost })
    let first
    await act(async () => { first = result.current.createContest(request)
      await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1)) })
    expect(result.current.isSubmitting).toBe(true)
    expect((await run(() => result.current.createContest(request))).error.message).toMatch(/em andamento/i)
    expect(apiPost).toHaveBeenCalledTimes(1)
    await act(async () => { resolvePost(manual); await first })
    expect(result.current.isSubmitting).toBe(false)
    let resolvePut; const apiGet = vi.fn(); const apiPut = vi.fn(() => new Promise((r) => { resolvePut = r }))
    const edit = render({ apiGet, apiPut }).result
    let update
    await act(async () => { update = edit.current.updateContest(20, request)
      await waitFor(() => expect(apiPut).toHaveBeenCalledTimes(1)) })
    expect((await run(() => edit.current.reconcile())).error.message)
      .toBe('Aguarde a operação de concurso em andamento antes de reconciliar.')
    expect(apiGet).not.toHaveBeenCalled()
    await act(async () => { resolvePut(imported); await update })
    expect(edit.current.state).toEqual({ status: 'success', mode: 'edit', contest: imported })
  })
  it('PUT sem origensExternas preserva proveniência retornada', async () => {
    const apiPut = vi.fn().mockResolvedValue(imported)
    const { result } = render({ apiPut })
    expect(await run(() => result.current.updateContest(20, request))).toEqual({ value: imported })
    expect(apiPut).toHaveBeenCalledWith('/api/concursos/20', request)
    expect(apiPut.mock.calls[0][1]).not.toHaveProperty('origensExternas')
    expect(result.current.state.contest.origensExternas).toEqual(imported.origensExternas)
  })
  it('edição incerta confirma por consulta individual se dados conferem', async () => {
    const apiPut = vi.fn().mockRejectedValue(new TypeError('x')); const apiGet = vi.fn().mockResolvedValue(imported)
    const { result } = render({ apiGet, apiPut })
    await run(() => result.current.updateContest(20, request))
    expect(result.current.state.status).toBe('uncertain')
    expect(await run(() => result.current.reconcile())).toEqual({ value: imported })
    expect(apiGet).toHaveBeenCalledWith('/api/concursos/20')
    expect(result.current.state).toMatchObject({ status: 'success', mode: 'edit', contest: imported })
    expect(apiPut).toHaveBeenCalledTimes(1)
  })
  it('edição incerta divergente bloqueia PUT; encerrar libera sem chamar API', async () => {
    const apiGet = vi.fn().mockResolvedValue({ ...imported, nome: 'Nome anterior' })
    const apiPut = vi.fn().mockRejectedValueOnce(new TypeError('x')).mockResolvedValueOnce(imported)
    const { result } = render({ apiGet, apiPut })
    await run(() => result.current.updateContest(20, request))
    expect(await run(() => result.current.reconcile())).toEqual({ value: null })
    expect(result.current.state.status).toBe('uncertain')
    expect((await run(() => result.current.updateContest(20, request))).error.message).toMatch(/reconcilie/i)
    expect(apiPut).toHaveBeenCalledTimes(1)
    const calls = [apiGet.mock.calls.length, apiPut.mock.calls.length]
    let stopped; act(() => { stopped = result.current.stopTrackingUncertainMutation() })
    expect(stopped).toBe(true)
    expect([apiGet.mock.calls.length, apiPut.mock.calls.length]).toEqual(calls)
    expect(await run(() => result.current.updateContest(20, request))).toEqual({ value: imported })
  })
  it('404 na edição é definitivo e permite tentar de novo', async () => {
    const apiPut = vi.fn().mockRejectedValue(new HttpError('Concurso não encontrado.', 404))
    const { result } = render({ apiPut })
    expect((await run(() => result.current.updateContest(20, request))).error.message).toBe('Concurso não encontrado.')
    expect(result.current.state).toMatchObject({ status: 'not-found' })
    await run(() => result.current.updateContest(20, request))
    expect(apiPut).toHaveBeenCalledTimes(2)
  })
})
