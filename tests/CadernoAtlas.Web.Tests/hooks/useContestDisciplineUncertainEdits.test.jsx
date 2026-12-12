import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearAllUncertainDisciplineEdits,
  useContestDisciplineUncertainEdits,
} from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainEdits'

const storageKey = 'cadernoatlas:uncertain-discipline-edits'

const record = {
  concursoId: 10,
  disciplineId: 1,
  disciplineName: 'Direito Constitucional',
  requested: { nome: 'Direito Constitucional Atualizado', ordem: 5 },
}

beforeEach(() => {
  clearAllUncertainDisciplineEdits()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  clearAllUncertainDisciplineEdits()
  sessionStorage.clear()
  vi.clearAllMocks()
})

describe('useContestDisciplineUncertainEdits', () => {
  it('registrar em uma instância reflete na outra', () => {
    const first = renderHook(() =>
      useContestDisciplineUncertainEdits(),
    )
    const second = renderHook(() =>
      useContestDisciplineUncertainEdits(),
    )

    expect(first.result.current.uncertainEdits).toEqual([])
    expect(second.result.current.uncertainEdits).toEqual([])

    act(() => {
      first.result.current.registerEditUncertain(record)
    })

    expect(first.result.current.uncertainEdits).toEqual([
      expect.objectContaining({
        concursoId: 10,
        disciplineId: 1,
        disciplineName: 'Direito Constitucional',
        requested: { nome: 'Direito Constitucional Atualizado', ordem: 5 },
        operation: 'edit',
      }),
    ])
    // A outra instância enxerga o registro, não só um novo render
    // com o valor antigo.
    expect(second.result.current.uncertainEdits).toEqual(
      first.result.current.uncertainEdits,
    )
    expect(second.result.current.isEditUncertain(10, 1)).toBe(true)
    expect(second.result.current.hasAnyEditUncertain).toBe(true)
    expect(
      JSON.parse(sessionStorage.getItem(storageKey)),
    ).toHaveLength(1)
  })

  it('limpar em uma instância reflete na outra', () => {
    const first = renderHook(() =>
      useContestDisciplineUncertainEdits(),
    )
    const second = renderHook(() =>
      useContestDisciplineUncertainEdits(),
    )

    act(() => {
      first.result.current.registerEditUncertain(record)
    })

    expect(second.result.current.uncertainEdits).toHaveLength(1)

    act(() => {
      second.result.current.clearEditUncertain(10, 1)
    })

    expect(second.result.current.uncertainEdits).toEqual([])
    expect(first.result.current.uncertainEdits).toEqual([])
    expect(first.result.current.isEditUncertain(10, 1)).toBe(false)
    expect(first.result.current.hasAnyEditUncertain).toBe(false)
    expect(JSON.parse(sessionStorage.getItem(storageKey))).toEqual([])
  })

  it('clearAll reflete em todas as instâncias', () => {
    const first = renderHook(() =>
      useContestDisciplineUncertainEdits(),
    )
    const second = renderHook(() =>
      useContestDisciplineUncertainEdits(),
    )

    act(() => {
      first.result.current.registerEditUncertain(record)
      first.result.current.registerEditUncertain({
        concursoId: 10,
        disciplineId: 2,
        disciplineName: 'Língua Portuguesa',
        requested: { nome: 'Língua Portuguesa Atualizada', ordem: 1 },
      })
    })

    expect(first.result.current.uncertainEdits).toHaveLength(2)
    expect(second.result.current.uncertainEdits).toHaveLength(2)

    act(() => {
      clearAllUncertainDisciplineEdits()
    })

    expect(first.result.current.uncertainEdits).toEqual([])
    expect(second.result.current.uncertainEdits).toEqual([])
    expect(sessionStorage.getItem(storageKey)).toBeNull()
  })

  it('não registra duplicado para o mesmo concurso e disciplina', () => {
    const first = renderHook(() =>
      useContestDisciplineUncertainEdits(),
    )
    const second = renderHook(() =>
      useContestDisciplineUncertainEdits(),
    )

    act(() => {
      first.result.current.registerEditUncertain(record)
      second.result.current.registerEditUncertain(record)
    })

    expect(first.result.current.uncertainEdits).toHaveLength(1)
    expect(second.result.current.uncertainEdits).toHaveLength(1)
  })

  it('restaura após remontar e descarta registros inválidos', () => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([
        {
          ...record,
          operation: 'edit',
          timestamp: 1_700_000_000_000,
        },
        { concursoId: 10, disciplineId: 2, operation: 'edit' },
        {
          concursoId: 10,
          disciplineId: 3,
          disciplineName: 'Raciocínio Lógico',
          requested: { nome: '   ', ordem: 2 },
          operation: 'edit',
          timestamp: 1_700_000_000_000,
        },
        'lixo',
      ]),
    )

    const first = renderHook(() => useContestDisciplineUncertainEdits())

    expect(first.result.current.uncertainEdits).toEqual([
      expect.objectContaining({
        disciplineId: 1,
        requested: { nome: 'Direito Constitucional Atualizado', ordem: 5 },
      }),
    ])
    expect(first.result.current.isEditUncertain(10, 1)).toBe(true)
    expect(first.result.current.isEditUncertain(11, 1)).toBe(false)

    first.unmount()

    const second = renderHook(() => useContestDisciplineUncertainEdits())

    expect(second.result.current.uncertainEdits).toHaveLength(1)
  })

  it('remover uma edição preserva as outras e isola por concurso', () => {
    const { result } = renderHook(() =>
      useContestDisciplineUncertainEdits(),
    )

    act(() => {
      result.current.registerEditUncertain(record)
      result.current.registerEditUncertain({
        concursoId: 10,
        disciplineId: 2,
        disciplineName: 'Língua Portuguesa',
        requested: { nome: 'Língua Portuguesa Atualizada', ordem: 1 },
      })
      result.current.registerEditUncertain({
        concursoId: 11,
        disciplineId: 1,
        disciplineName: 'Direito Constitucional',
        requested: { nome: 'Outro Nome', ordem: 0 },
      })
    })

    expect(result.current.uncertainEdits).toHaveLength(3)

    act(() => {
      result.current.clearEditUncertain(10, 1)
    })

    expect(result.current.uncertainEdits).toEqual([
      expect.objectContaining({ concursoId: 10, disciplineId: 2 }),
      expect.objectContaining({ concursoId: 11, disciplineId: 1 }),
    ])
    expect(result.current.isEditUncertain(11, 1)).toBe(true)
  })
})
