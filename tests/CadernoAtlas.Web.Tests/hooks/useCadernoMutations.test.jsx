import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { MutationSyncError } from '../../../src/CadernoAtlas.Web/src/features/shared/mutationOutcome'
import { useCadernos } from '../../../src/CadernoAtlas.Web/src/features/study-notebooks/useCadernos'
import { useCadernoMutations } from '../../../src/CadernoAtlas.Web/src/features/study-notebooks/useCadernoMutations'
import { runHookAction as run, expectCalledOnce, expectNotCalled, hookState, gate, mockResolvedValue, mockRejectedValue } from '../helpers/ui.js'

const request = { titulo: 'Matemática', descricao: 'Funções' }
const caderno = { id: 1, ...request, criadoEm: '2026-12-01T10:00:00Z' }
const outro = { id: 2, titulo: 'História', descricao: null, criadoEm: '2026-12-02T10:00:00Z' }
const render = (options) => renderHook(() => useCadernoMutations(options))
const create = (result, req = request) => run(() => result.current.createCaderno(req))
const update = (result, req = request) => run(() => result.current.updateCaderno(1, req))
const remove = (result) => run(() => result.current.deleteCaderno(caderno))
const reconcile = (result) => run(() => result.current.reconcile())
const network = () => new TypeError('Failed to fetch')

describe('useCadernos (lista)', () => {
  it('só consulta ao ativar; vazio, erro com retry preservando dados', async () => {
    const apiGet = vi.fn().mockResolvedValueOnce([])
      .mockResolvedValueOnce([caderno]).mockRejectedValueOnce(new Error('Falha ao atualizar'))
    const { result, rerender } = renderHook(({ a }) => useCadernos({ active: a, apiGet }),
      { initialProps: { a: false } })
    expectNotCalled(apiGet)
    rerender({ a: true })
    await waitFor(() => expect(hookState(result)).toEqual({ status: 'success', data: [], error: null }))
    act(() => result.current.retry())
    await waitFor(() => expect(hookState(result).data).toEqual([caderno]))
    act(() => result.current.retry())
    await waitFor(() => expect(hookState(result)).toMatchObject({ status: 'error', data: [caderno] }))
    expect(apiGet).toHaveBeenCalledWith('/api/cadernos', expect.anything())
  })
})

describe('useCadernoMutations — cadastro', () => {
  it('linha de base, POST normalizado e atualização da lista; falha da linha de base não envia POST', async () => {
    const apiGet = vi.fn().mockResolvedValueOnce([outro]).mockResolvedValueOnce([outro, caderno])
    const apiPost = mockResolvedValue(caderno)
    const { result } = render({ apiGet, apiPost })
    expect(await create(result, { titulo: '  Matemática ', descricao: '  Funções ' })).toEqual({ value: caderno })
    expect(apiPost).toHaveBeenCalledWith('/api/cadernos', request)
    expect(apiGet).toHaveBeenCalledTimes(2)
    expect(hookState(result)).toMatchObject({ status: 'success', mode: 'create' })

    const blockedPost = vi.fn()
    const falha = render({ apiGet: mockRejectedValue(new Error('Falha ao consultar')), apiPost: blockedPost }).result
    expect((await create(falha)).error.message).toMatch(/Falha ao consultar/)
    expectNotCalled(blockedPost)
    expect(hookState(falha)).toMatchObject({ status: 'error', mode: 'create' })
  })

  it('POST confirmado com falha de atualização gera MutationSyncError sem repetir', async () => {
    const apiGet = vi.fn().mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('lista fora'))
    const apiPost = mockResolvedValue(caderno)
    const { result } = render({ apiGet, apiPost })
    const outcome = await create(result)
    expect(outcome.error).toBeInstanceOf(MutationSyncError)
    expect(hookState(result)).toMatchObject({ status: 'sync-failed', mode: 'create' })
    expectCalledOnce(apiPost)
  })

  it.each([['único candidato', [caderno]], ['nenhum', []], ['vários', [caderno, { ...caderno, id: 3 }]]])(
    'POST incerto com %s: sem escolha automática nem repetição; aceite ou encerramento explícitos',
    async (_label, found) => {
      const apiGet = vi.fn().mockResolvedValueOnce([outro]).mockResolvedValue(found)
      const apiPost = mockRejectedValue(network())
      const apiPut = vi.fn(); const apiDelete = vi.fn()
      const { result } = render({ apiGet, apiPost, apiPut, apiDelete })
      await create(result)
      expect(hookState(result)).toMatchObject({ status: 'uncertain', mode: 'create' })
      expect((await update(result)).error.message).toMatch(/reconcilie/i)
      expect((await remove(result)).error.message).toMatch(/reconcilie/i)
      expectNotCalled(apiPut); expectNotCalled(apiDelete)
      expect(await reconcile(result)).toEqual({ value: false })
      expect(hookState(result).possibleMatch ?? null).toEqual(found.length === 1 ? caderno : null)
      if (found.length > 1) expect(hookState(result).message).toMatch(/vários cadastros/i)
      expectCalledOnce(apiPost)
      if (found.length === 1) {
        expect(await run(() => result.current.acceptPossibleMatch())).toEqual({ value: true })
        expect(hookState(result)).toMatchObject({ status: 'reconciled', caderno })
        return
      }
      let stopped
      act(() => { stopped = result.current.stopTrackingUncertainMutation() })
      expect(stopped).toBe(true)
      expect(hookState(result)).toEqual({ status: 'idle' })
      expectCalledOnce(apiPost)
    })

  it('falha na reconciliação do cadastro preserva pendência e invalida correspondência anterior', async () => {
    const apiGet = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([caderno])
      .mockRejectedValueOnce(new Error('consulta fora'))
    const apiPost = mockRejectedValue(new HttpError('indisponível', 503))
    const { result } = render({ apiGet, apiPost })
    await create(result)
    await reconcile(result)
    expect(hookState(result).possibleMatch).toEqual(caderno)
    expect((await reconcile(result)).error.message).toMatch(/consulta fora/)
    expect(hookState(result)).toMatchObject({ status: 'uncertain', reconciliationError: 'consulta fora' })
    expect(hookState(result).possibleMatch).toBeUndefined()
    expect(await run(() => result.current.acceptPossibleMatch())).toEqual({ value: false })
    expectCalledOnce(apiPost)
  })

  it('aceite reconfirma o candidato: se ele sumiu ou mudou, preserva a pendência', async () => {
    const apiGet = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([caderno])
      .mockResolvedValueOnce([])
    const apiPost = mockRejectedValue(network())
    const { result } = render({ apiGet, apiPost })
    await create(result)
    await reconcile(result)
    expect(hookState(result).possibleMatch).toEqual(caderno)
    expect(await run(() => result.current.acceptPossibleMatch())).toEqual({ value: false })
    expect(hookState(result)).toMatchObject({ status: 'uncertain', mode: 'create' })
    expect(hookState(result).possibleMatch).toBeUndefined()
    expect(hookState(result).message).toMatch(/não está mais na lista/)
    expectCalledOnce(apiPost)
  })
})

describe('useCadernoMutations — edição', () => {
  it('PUT confirmado atualiza lista; 404 e erro definido são terminais', async () => {
    const apiGet = mockResolvedValue([caderno]); const apiPut = mockResolvedValue(caderno)
    const { result } = render({ apiGet, apiPut })
    expect(await update(result)).toEqual({ value: caderno })
    expect(apiPut).toHaveBeenCalledWith('/api/cadernos/1', request)
    expectCalledOnce(apiGet)

    const semRegistro = render({ apiPut: mockRejectedValue(new HttpError('não encontrado', 404)) }).result
    await update(semRegistro)
    expect(hookState(semRegistro)).toMatchObject({ status: 'not-found' })

    const invalido = render({ apiPut: mockRejectedValue(new HttpError('título inválido', 400)) }).result
    await update(invalido)
    expect(hookState(invalido)).toMatchObject({ status: 'error', mode: 'edit', message: 'título inválido' })
  })

  async function uncertainEdit({ current, putAfter } = {}) {
    const apiPut = vi.fn().mockRejectedValueOnce(network())
    if (putAfter) apiPut.mockImplementation(putAfter)
    const apiGet = vi.fn()
    const { result } = render({ apiGet, apiPut })
    await update(result)
    expect(hookState(result)).toMatchObject({ status: 'uncertain', mode: 'edit', requested: request })
    return { result, apiGet, apiPut, current }
  }

  it('incerta com dados iguais reconcilia sem novo PUT; 404 na consulta resolve como não encontrado', async () => {
    const igual = await uncertainEdit()
    igual.apiGet.mockResolvedValueOnce(caderno).mockResolvedValueOnce([caderno])
    expect(await reconcile(igual.result)).toEqual({ value: true })
    expectCalledOnce(igual.apiPut)
    expect(hookState(igual.result)).toMatchObject({ status: 'success', mode: 'edit' })

    const sumiu = await uncertainEdit()
    sumiu.apiGet.mockRejectedValueOnce(new HttpError('não encontrado', 404))
    expect(await reconcile(sumiu.result)).toEqual({ value: true })
    expect(hookState(sumiu.result)).toMatchObject({ status: 'not-found' })
    expectCalledOnce(sumiu.apiPut)
  })

  it('dados diferentes: decisão exige consulta prévia e nova consulta; usar atuais não envia PUT', async () => {
    const anterior = { ...caderno, titulo: 'Matemática antiga', descricao: null }
    const { result, apiGet, apiPut } = await uncertainEdit()
    const keep = () => run(() => result.current.keepCurrentAfterUncertainEdit())
    expect((await keep()).error.message).toMatch(/consulte/i)
    expectNotCalled(apiGet); expectCalledOnce(apiPut)
    apiGet.mockResolvedValueOnce(anterior)
    expect(await reconcile(result)).toEqual({ value: false })
    expect(hookState(result).current).toEqual(anterior)
    apiGet.mockResolvedValueOnce(anterior).mockResolvedValueOnce([anterior])
    expect(await keep()).toEqual({ value: true })
    expect(apiGet).toHaveBeenCalledTimes(3) // reconciliação + reconfirmação + lista
    expectCalledOnce(apiPut)
    expect(hookState(result)).toMatchObject({ status: 'reconciled', caderno: anterior })
  })

  it('reaplicar: nova consulta e no máximo um PUT com valores originais; já iguais não envia PUT', async () => {
    const anterior = { ...caderno, titulo: 'Matemática antiga' }
    const { result, apiGet, apiPut } = await uncertainEdit({ putAfter: async () => caderno })
    apiGet.mockResolvedValueOnce(anterior).mockResolvedValueOnce(anterior).mockResolvedValueOnce([caderno])
    await reconcile(result)
    expect(await run(() => result.current.reapplyAfterUncertainEdit())).toEqual({ value: true })
    expect(apiPut).toHaveBeenCalledTimes(2)
    expect(apiPut).toHaveBeenLastCalledWith('/api/cadernos/1', request)

    const iguais = await uncertainEdit()
    iguais.apiGet.mockResolvedValueOnce(anterior).mockResolvedValueOnce(caderno).mockResolvedValueOnce([caderno])
    await reconcile(iguais.result)
    expect(await run(() => iguais.result.current.reapplyAfterUncertainEdit())).toEqual({ value: true })
    expectCalledOnce(iguais.apiPut)
  })

  it('falha na decisão preserva pendência, invalida consulta antiga e exige nova consulta', async () => {
    const anterior = { ...caderno, titulo: 'Matemática antiga' }
    const { result, apiGet, apiPut } = await uncertainEdit({ putAfter: async () => { throw network() } })
    apiGet.mockResolvedValueOnce(anterior)
    await reconcile(result)
    apiGet.mockRejectedValueOnce(new Error('consulta fora'))
    expect(await run(() => result.current.reapplyAfterUncertainEdit())).toEqual({ value: false })
    expect(hookState(result)).toMatchObject({ status: 'uncertain', mode: 'edit' })
    expect(hookState(result).current).toBeUndefined()
    expect(hookState(result).reconciliationError).toMatch(/consulte.*novamente/i)
    const calls = apiGet.mock.calls.length
    expect((await run(() => result.current.reapplyAfterUncertainEdit())).error.message).toMatch(/consulte/i)
    expect(apiGet).toHaveBeenCalledTimes(calls)
    expectCalledOnce(apiPut)
    // Nova consulta reautoriza; PUT da reaplicação falha e preserva de novo.
    apiGet.mockResolvedValueOnce(anterior).mockResolvedValueOnce(anterior)
    await reconcile(result)
    expect(await run(() => result.current.reapplyAfterUncertainEdit())).toEqual({ value: false })
    expect(apiPut).toHaveBeenCalledTimes(2)
    expect(hookState(result)).toMatchObject({ status: 'uncertain', mode: 'edit' })
    expect(hookState(result).current).toBeUndefined()
  })
})

describe('useCadernoMutations — exclusão', () => {
  it('DELETE confirmado e 404 resolvem; falha de lista gera MutationSyncError', async () => {
    const apiGet = mockResolvedValue([]); const apiDelete = mockResolvedValue(undefined)
    const { result } = render({ apiGet, apiDelete })
    expect(await remove(result)).toEqual({ value: undefined })
    expect(apiDelete).toHaveBeenCalledWith('/api/cadernos/1')
    expect(hookState(result)).toMatchObject({ status: 'deleted', cadernoId: 1 })

    const jaExcluido = render({ apiGet: mockResolvedValue([]),
      apiDelete: mockRejectedValue(new HttpError('não encontrado', 404)) }).result
    expect(await remove(jaExcluido)).toEqual({ value: undefined })
    expect(hookState(jaExcluido).message).toMatch(/já havia sido excluído/)

    const sync = render({ apiGet: mockRejectedValue(new Error('lista fora')),
      apiDelete: mockResolvedValue(undefined) }).result
    expect((await remove(sync)).error).toBeInstanceOf(MutationSyncError)
    expect(hookState(sync)).toMatchObject({ status: 'sync-failed', mode: 'delete' })
  })

  async function uncertainDelete(deleteAfter) {
    const apiDelete = vi.fn().mockRejectedValueOnce(new HttpError('indisponível', 503))
    if (deleteAfter) apiDelete.mockImplementation(deleteAfter)
    const apiGet = vi.fn()
    const { result } = render({ apiGet, apiDelete })
    await remove(result)
    expect(hookState(result)).toMatchObject({ status: 'uncertain', mode: 'delete', titulo: 'Matemática' })
    return { result, apiGet, apiDelete }
  }

  it('incerta com GET 404 confirma exclusão sem repetir DELETE', async () => {
    const { result, apiGet, apiDelete } = await uncertainDelete()
    apiGet.mockRejectedValueOnce(new HttpError('não encontrado', 404)).mockResolvedValueOnce([])
    expect(await reconcile(result)).toEqual({ value: true })
    expect(hookState(result)).toMatchObject({ status: 'deleted' })
    expectCalledOnce(apiDelete)
  })

  it('GET 200 preserva e expõe atuais; manter usa nova consulta sem DELETE', async () => {
    const { result, apiGet, apiDelete } = await uncertainDelete()
    expect((await run(() => result.current.keepAfterUncertainDelete())).error.message).toMatch(/consulte/i)
    apiGet.mockResolvedValueOnce(caderno)
    expect(await reconcile(result)).toEqual({ value: false })
    expect(hookState(result).current).toEqual(caderno)
    apiGet.mockResolvedValueOnce(caderno).mockResolvedValueOnce([caderno])
    expect(await run(() => result.current.keepAfterUncertainDelete())).toEqual({ value: true })
    expectCalledOnce(apiDelete)
    expect(hookState(result)).toMatchObject({ status: 'reconciled', caderno })
  })

  it('excluir novamente: nova consulta e um DELETE; 404 na reconfirmação resolve sem DELETE', async () => {
    const { result, apiGet, apiDelete } = await uncertainDelete(async () => undefined)
    apiGet.mockResolvedValueOnce(caderno).mockResolvedValueOnce(caderno).mockResolvedValueOnce([])
    await reconcile(result)
    expect(await run(() => result.current.deleteAgainAfterUncertain())).toEqual({ value: true })
    expect(apiDelete).toHaveBeenCalledTimes(2)
    expect(hookState(result)).toMatchObject({ status: 'deleted' })

    const sumiu = await uncertainDelete()
    sumiu.apiGet.mockResolvedValueOnce(caderno)
      .mockRejectedValueOnce(new HttpError('não encontrado', 404)).mockResolvedValueOnce([])
    await reconcile(sumiu.result)
    expect(await run(() => sumiu.result.current.deleteAgainAfterUncertain())).toEqual({ value: true })
    expectCalledOnce(sumiu.apiDelete)
  })

  it('falha na decisão de exclusão preserva pendência e exige nova consulta', async () => {
    const { result, apiGet, apiDelete } = await uncertainDelete(async () => { throw network() })
    apiGet.mockResolvedValueOnce(caderno).mockResolvedValueOnce(caderno)
    await reconcile(result)
    expect(await run(() => result.current.deleteAgainAfterUncertain())).toEqual({ value: false })
    expect(apiDelete).toHaveBeenCalledTimes(2)
    expect(hookState(result)).toMatchObject({ status: 'uncertain', mode: 'delete' })
    expect(hookState(result).current).toBeUndefined()
    expect((await run(() => result.current.keepAfterUncertainDelete())).error.message).toMatch(/consulte/i)
  })
})

describe('useCadernoMutations — concorrência', () => {
  it('operação em andamento bloqueia mutações e reconciliação', async () => {
    const [postPromise, resolvePost] = gate()
    const apiPost = vi.fn(() => postPromise)
    const apiGet = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([caderno])
    const { result } = render({ apiGet, apiPost, apiPut: vi.fn(), apiDelete: vi.fn() })
    let first
    await act(async () => {
      first = result.current.createCaderno(request)
      await waitFor(() => expectCalledOnce(apiPost))
    })
    expect((await create(result)).error.message).toMatch(/em andamento/i)
    expect((await update(result)).error.message).toMatch(/em andamento/i)
    expect((await reconcile(result)).error.message).toMatch(/antes de reconciliar/i)
    expectCalledOnce(apiPost)
    await act(async () => { resolvePost(caderno); await first })
    expect(hookState(result)).toMatchObject({ status: 'success' })
  })
})
