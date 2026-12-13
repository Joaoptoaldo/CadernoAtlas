import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { apiPost, apiPut } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useDemandMutations } from '../../../src/CadernoAtlas.Web/src/features/demands/useDemandMutations'
import { useDemandList } from '../../../src/CadernoAtlas.Web/src/features/demands/useDemandList'

vi.mock('../../../src/CadernoAtlas.Web/src/apiClient', () => ({
  apiPost: vi.fn(),
  apiPut: vi.fn(),
  isHttpError: (error) => error instanceof Error && 'status' in error && typeof error.status === 'number',
}))

function makeOptions() {
  const locks = {}
  for (const name of ['DataMutation', 'DemandCreation', 'DemandUpdate', 'AvailabilityCreation', 'Confirmation', 'TaskMutation']) {
    const ref = { current: false }
    locks[`${name[0].toLowerCase()}${name.slice(1)}InProgressRef`] = ref
    locks[`set${name}InProgress`] = (value) => { ref.current = value }
  }
  return {
    concurrencyLocks: locks,
    invalidatePreview: vi.fn(),
    refreshAllDemands: vi.fn().mockResolvedValue(undefined),
    reconcileAllDemands: vi.fn().mockResolvedValue([]),
    setDemandState: vi.fn(),
    setDemandReloadToken: vi.fn(),
  }
}

describe('useDemandMutations', () => {
  it('erro de tarefa: 422 não invalida a prévia; 503 invalida', async () => {
    const options = makeOptions()
    apiPost.mockRejectedValueOnce(Object.assign(new Error('Dados inválidos'), { status: 422 }))
    apiPut.mockRejectedValueOnce(Object.assign(new Error('Falha temporária'), { status: 503 }))
    const { result } = renderHook(() => useDemandMutations(options))
    await act(async () => {
      await expect(result.current.createDemandTask(1, { titulo: 'Tarefa' })).rejects.toThrow('Dados inválidos')
    })
    expect(options.invalidatePreview).not.toHaveBeenCalled()
    await act(async () => {
      await expect(result.current.updateDemandTask(1, 2, { titulo: 'Tarefa', ordem: 0, situacao: 0 }))
        .rejects.toThrow('Falha temporária')
    })
    expect(options.invalidatePreview).toHaveBeenCalledTimes(1)
  })
})

describe('useDemandList', () => {
  it('aborta consultas ao desmontar', () => {
    const apiGet = vi.fn(() => new Promise(() => {}))
    const { unmount } = renderHook(() => useDemandList({ apiGet, getErrorMessage: (e, fb) => (e instanceof Error ? e.message : fb) }))
    expect(apiGet).toHaveBeenCalledTimes(2)
    const signals = apiGet.mock.calls.map((call) => call[1])
    expect(signals.every((s) => s instanceof AbortSignal)).toBe(true); unmount()
    expect(signals.every((s) => s.aborted)).toBe(true)
  })
})
