import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearAllUncertainDisciplineDeletions,
  useContestDisciplineUncertainDeletions,
} from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainDeletions'

const storageKey = 'cadernoatlas:uncertain-discipline-deletions'

const record = {
  concursoId: 10,
  disciplineId: 1,
  disciplineName: 'Direito Constitucional',
  ordem: 0,
}

beforeEach(() => {
  clearAllUncertainDisciplineDeletions()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  clearAllUncertainDisciplineDeletions()
  sessionStorage.clear()
  vi.clearAllMocks()
})

describe('useContestDisciplineUncertainDeletions', () => {
  it('registrar em uma instância reflete na outra', () => {
    const first = renderHook(() =>
      useContestDisciplineUncertainDeletions(),
    )
    const second = renderHook(() =>
      useContestDisciplineUncertainDeletions(),
    )

    expect(first.result.current.uncertainDeletions).toEqual([])
    expect(second.result.current.uncertainDeletions).toEqual([])

    act(() => {
      first.result.current.registerDeleteUncertain(record)
    })

    expect(first.result.current.uncertainDeletions).toEqual([
      expect.objectContaining({
        concursoId: 10,
        disciplineId: 1,
        disciplineName: 'Direito Constitucional',
        ordem: 0,
        operation: 'delete',
      }),
    ])
    // A outra instância enxerga o registro, não só um novo render
    // com o valor antigo.
    expect(second.result.current.uncertainDeletions).toEqual(
      first.result.current.uncertainDeletions,
    )
    expect(second.result.current.isDeleteUncertain(10, 1)).toBe(true)
    expect(second.result.current.hasAnyDeleteUncertain).toBe(true)
    expect(
      JSON.parse(sessionStorage.getItem(storageKey)),
    ).toHaveLength(1)
  })

  it('limpar em uma instância reflete na outra', () => {
    const first = renderHook(() =>
      useContestDisciplineUncertainDeletions(),
    )
    const second = renderHook(() =>
      useContestDisciplineUncertainDeletions(),
    )

    act(() => {
      first.result.current.registerDeleteUncertain(record)
    })

    expect(second.result.current.uncertainDeletions).toHaveLength(1)

    act(() => {
      second.result.current.clearDeleteUncertain(10, 1)
    })

    expect(second.result.current.uncertainDeletions).toEqual([])
    expect(first.result.current.uncertainDeletions).toEqual([])
    expect(first.result.current.isDeleteUncertain(10, 1)).toBe(false)
    expect(first.result.current.hasAnyDeleteUncertain).toBe(false)
    expect(JSON.parse(sessionStorage.getItem(storageKey))).toEqual([])
  })

  it('clearAll reflete em todas as instâncias', () => {
    const first = renderHook(() =>
      useContestDisciplineUncertainDeletions(),
    )
    const second = renderHook(() =>
      useContestDisciplineUncertainDeletions(),
    )

    act(() => {
      first.result.current.registerDeleteUncertain(record)
      first.result.current.registerDeleteUncertain({
        concursoId: 10,
        disciplineId: 2,
        disciplineName: 'Língua Portuguesa',
        ordem: 1,
      })
    })

    expect(first.result.current.uncertainDeletions).toHaveLength(2)
    expect(second.result.current.uncertainDeletions).toHaveLength(2)

    act(() => {
      clearAllUncertainDisciplineDeletions()
    })

    expect(first.result.current.uncertainDeletions).toEqual([])
    expect(second.result.current.uncertainDeletions).toEqual([])
    expect(sessionStorage.getItem(storageKey)).toBeNull()
  })

  it('não registra duplicado para o mesmo concurso e disciplina', () => {
    const first = renderHook(() =>
      useContestDisciplineUncertainDeletions(),
    )
    const second = renderHook(() =>
      useContestDisciplineUncertainDeletions(),
    )

    act(() => {
      first.result.current.registerDeleteUncertain(record)
      second.result.current.registerDeleteUncertain(record)
    })

    expect(first.result.current.uncertainDeletions).toHaveLength(1)
    expect(second.result.current.uncertainDeletions).toHaveLength(1)
  })
})
