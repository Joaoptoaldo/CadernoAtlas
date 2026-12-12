import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { apiPost, apiPut } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useDemandMutations } from '../../../src/CadernoAtlas.Web/src/features/demands/useDemandMutations'

vi.mock('../../../src/CadernoAtlas.Web/src/apiClient', () => ({
  apiPost: vi.fn(),
  apiPut: vi.fn(),
  isHttpError: (error) => error instanceof Error && 'status' in error && typeof error.status === 'number',
}))

function makeOptions() {
  const locks = {}
  for (const name of ['DataMutation', 'DemandCreation', 'DemandUpdate', 'AvailabilityCreation', 'Confirmation', 'TaskMutation']) {
    const ref = { current: false }; locks[`${name[0].toLowerCase()}${name.slice(1)}InProgressRef`] = ref
    locks[`set${name}InProgress`] = (value) => { ref.current = value }
  }; const options = {
    concurrencyLocks: locks,
    invalidatePreview: vi.fn(),
    refreshAllDemands: vi.fn().mockResolvedValue(undefined),
    reconcileAllDemands: vi.fn().mockResolvedValue([]),
    setDemandState: vi.fn(),
    setDemandReloadToken: vi.fn(),
  }; return { options, locks }
}

afterEach(() => vi.clearAllMocks())

describe('useDemandMutations', () => {
  it('bloqueia a criação de demanda enquanto uma disponibilidade está sendo criada', async () => {
    const { options, locks } = makeOptions(); locks.availabilityCreationInProgressRef.current = true
    const { result } = renderHook(() => useDemandMutations(options)); await act(async () => {
      await expect(result.current.createDemand({ titulo: 'Nova demanda' }))
        .rejects.toThrow('Aguarde a operação em andamento')
    }); expect(apiPost).not.toHaveBeenCalled()
  })

  it.each([
    ['erro HTTP 422 conhecido não invalida', Object.assign(new Error('Dados inválidos'), { status: 422 }),
      Object.assign(new Error('Dados inválidos'), { status: 422 }), 0],
    ['rede e HTTP 5xx invalidam', new TypeError('Failed to fetch'),
      Object.assign(new Error('Falha temporária'), { status: 503 }), 2],
    ['HTTP 408 e 429 invalidam', Object.assign(new Error('Tempo esgotado'), { status: 408 }),
      Object.assign(new Error('Muitas requisições'), { status: 429 }), 2],
  ])('prévia em erro de tarefa: %s', async (_n, erroPost, erroPut, invalidacoes) => {
    const { options } = makeOptions(); apiPost.mockRejectedValueOnce(erroPost)
    apiPut.mockRejectedValueOnce(erroPut); const { result } = renderHook(() => useDemandMutations(options)); await act(async () => {
      await expect(result.current.createDemandTask(1, { titulo: 'Tarefa' })).rejects.toThrow(erroPost.message)
    }); await act(async () => {
      await expect(result.current.updateDemandTask(1, 2, { titulo: 'Tarefa', ordem: 0, situacao: 0 }))
        .rejects.toThrow(erroPut.message)
    }); expect(options.invalidatePreview).toHaveBeenCalledTimes(invalidacoes)
  })

  it('cadastro confirmado com falha de sincronização vira MutationSyncError e invalida a prévia', async () => {
    const { options } = makeOptions(); apiPost.mockResolvedValueOnce({ id: 2 })
    options.refreshAllDemands.mockRejectedValueOnce(new Error('sem rede')); const { result } = renderHook(() => useDemandMutations(options))
    await act(async () => {
      await expect(result.current.createDemand({ titulo: 'Nova demanda' }))
        .rejects.toMatchObject({ name: 'MutationSyncError', mutationConfirmed: true })
    }); expect(apiPost).toHaveBeenCalledTimes(1); expect(options.invalidatePreview).toHaveBeenCalled()
  })
})
