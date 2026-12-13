import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { apiPost, apiPut } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useDemandMutations } from '../../../src/CadernoAtlas.Web/src/features/demands/useDemandMutations'

vi.mock('../../../src/CadernoAtlas.Web/src/apiClient', () => ({
  apiPost: vi.fn(), apiPut: vi.fn(),
  isHttpError: (error) => error instanceof Error && 'status' in error && typeof error.status === 'number',
}))

function makeOptions() {
  const locks = {}
  for (const name of ['DataMutation', 'DemandCreation', 'DemandUpdate', 'AvailabilityCreation', 'Confirmation', 'TaskMutation']) {
    const ref = { current: false }; locks[`${name[0].toLowerCase()}${name.slice(1)}InProgressRef`] = ref
    locks[`set${name}InProgress`] = (value) => { ref.current = value }
  }
  return { concurrencyLocks: locks, invalidatePreview: vi.fn(), setDemandState: vi.fn(), setDemandReloadToken: vi.fn(),
    refreshAllDemands: vi.fn().mockResolvedValue(undefined), reconcileAllDemands: vi.fn().mockResolvedValue([]) }
}

describe('useDemandMutations', () => {
  // Ramo unitário: erro definitivo de tarefa (422) não invalida; incerto (503) invalida.
  it('erro de tarefa: 422 não invalida a prévia; 503 invalida', async () => {
    const options = makeOptions()
    apiPost.mockRejectedValueOnce(Object.assign(new Error('Dados inválidos'), { status: 422 }))
    apiPut.mockRejectedValueOnce(Object.assign(new Error('Falha temporária'), { status: 503 }))
    const { result } = renderHook(() => useDemandMutations(options))
    const run = (call, message) => act(async () => { await expect(call()).rejects.toThrow(message) })
    await run(() => result.current.createDemandTask(1, { titulo: 'Tarefa' }), 'Dados inválidos')
    expect(options.invalidatePreview).not.toHaveBeenCalled()
    await run(() => result.current.updateDemandTask(1, 2, { titulo: 'Tarefa', ordem: 0, situacao: 0 }), 'Falha temporária')
    expect(options.invalidatePreview).toHaveBeenCalledTimes(1)
  })
})
