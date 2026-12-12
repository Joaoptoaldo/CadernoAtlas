import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearAllUncertainTopicEdits,
  useContestTopicUncertainEdits,
} from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainEdits'

const storageKey = 'cadernoatlas:uncertain-topic-edits'

const record = {
  concursoId: 10,
  disciplinaId: 2,
  topicoId: 1,
  topicDescricao: 'Direito Constitucional',
  requested: {
    descricao: 'Direito Constitucional Atualizado',
    ordem: 0,
    topicoPaiId: null,
    status: 'Estudando',
  },
}

beforeEach(() => {
  clearAllUncertainTopicEdits()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  clearAllUncertainTopicEdits()
  sessionStorage.clear()
  vi.clearAllMocks()
})

function readStoredEdits() {
  const stored = sessionStorage.getItem(storageKey)

  return stored ? JSON.parse(stored) : []
}

describe('useContestTopicUncertainEdits', () => {
  it('registra a edição incerta e a persiste em sessionStorage', () => {
    const { result } = renderHook(() => useContestTopicUncertainEdits())

    expect(result.current.uncertainEdits).toEqual([])
    expect(result.current.hasAnyEditUncertain).toBe(false)

    act(() => {
      result.current.registerEditUncertain(record)
    })

    expect(result.current.uncertainEdits).toEqual([
      expect.objectContaining({ ...record, operation: 'edit' }),
    ])
    expect(result.current.hasAnyEditUncertain).toBe(true)
    expect(result.current.isEditUncertain(10, 2, 1)).toBe(true)
    expect(readStoredEdits()).toEqual([
      expect.objectContaining({ ...record, operation: 'edit' }),
    ])
  })

  it('não duplica o registro do mesmo tópico', () => {
    const { result } = renderHook(() => useContestTopicUncertainEdits())

    act(() => {
      result.current.registerEditUncertain(record)
      result.current.registerEditUncertain(record)
    })

    expect(result.current.uncertainEdits).toHaveLength(1)
    expect(readStoredEdits()).toHaveLength(1)
  })

  it('recupera o registro após desmontar e montar novamente', () => {
    const firstRender = renderHook(() => useContestTopicUncertainEdits())

    act(() => {
      firstRender.result.current.registerEditUncertain(record)
    })
    firstRender.unmount()

    const secondRender = renderHook(() => useContestTopicUncertainEdits())

    expect(secondRender.result.current.uncertainEdits).toEqual([
      expect.objectContaining({ ...record, operation: 'edit' }),
    ])
  })

  it('limpa somente o registro reconciliado', () => {
    const { result } = renderHook(() => useContestTopicUncertainEdits())

    act(() => {
      result.current.registerEditUncertain(record)
      result.current.registerEditUncertain({
        ...record,
        topicoId: 3,
        topicDescricao: 'Direito Administrativo',
      })
    })

    act(() => {
      result.current.clearEditUncertain(10, 2, 1)
    })

    expect(result.current.uncertainEdits).toEqual([
      expect.objectContaining({ topicoId: 3 }),
    ])
    expect(readStoredEdits()).toHaveLength(1)
  })

  it('isola o registro por concurso, disciplina e tópico', () => {
    const { result } = renderHook(() => useContestTopicUncertainEdits())

    act(() => {
      result.current.registerEditUncertain(record)
    })

    expect(result.current.isEditUncertain(10, 2, 1)).toBe(true)
    expect(result.current.isEditUncertain(20, 2, 1)).toBe(false)
    expect(result.current.isEditUncertain(10, 3, 1)).toBe(false)
    expect(result.current.isEditUncertain(10, 2, 2)).toBe(false)
  })

  it('ignora registros inválidos gravados em sessionStorage', () => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([
        { ...record, operation: 'edit', timestamp: Date.now() },
        {
          ...record,
          topicoId: 2,
          requested: { ...record.requested, status: 'Inexistente' },
          operation: 'edit',
          timestamp: Date.now(),
        },
        {
          ...record,
          topicoId: 3,
          requested: { ...record.requested, ordem: -1 },
          operation: 'edit',
          timestamp: Date.now(),
        },
        'lixo',
      ]),
    )

    const { result } = renderHook(() => useContestTopicUncertainEdits())

    expect(result.current.uncertainEdits).toEqual([
      expect.objectContaining({ topicoId: 1 }),
    ])
  })

  it('recupera a partir de sessionStorage após recarregar os módulos', async () => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([
        { ...record, operation: 'edit', timestamp: Date.now() },
      ]),
    )

    vi.resetModules()

    const { useContestTopicUncertainEdits: freshHook } = await import(
      '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainEdits'
    )

    const { result } = renderHook(() => freshHook())

    expect(result.current.uncertainEdits).toEqual([
      expect.objectContaining({ ...record, operation: 'edit' }),
    ])
  })

  it('sincroniza a coleção entre instâncias do hook', () => {
    const first = renderHook(() => useContestTopicUncertainEdits())
    const second = renderHook(() => useContestTopicUncertainEdits())

    act(() => {
      first.result.current.registerEditUncertain(record)
    })

    expect(second.result.current.uncertainEdits).toEqual([
      expect.objectContaining({ ...record, operation: 'edit' }),
    ])

    act(() => {
      second.result.current.clearEditUncertain(10, 2, 1)
    })

    expect(first.result.current.uncertainEdits).toEqual([])
  })

  it('deduplica registros repetidos gravados em sessionStorage', () => {
    const stored = { ...record, operation: 'edit', timestamp: 1 }
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([stored, { ...stored, timestamp: 2 }]),
    )

    const { result } = renderHook(() => useContestTopicUncertainEdits())

    expect(result.current.uncertainEdits).toHaveLength(1)
  })

  it('falha de gravação expõe persistência indisponível e mantém o registro só em memória', () => {
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('QuotaExceededError')
      })

    try {
      const first = renderHook(() => useContestTopicUncertainEdits())
      const second = renderHook(() => useContestTopicUncertainEdits())

      expect(first.result.current.isPersistenceUnavailable).toBe(false)

      act(() => {
        first.result.current.registerEditUncertain(record)
      })

      // Registro presente e sincronizado entre instâncias, mas sem
      // falsa garantia de recuperação após recarregar.
      expect(first.result.current.uncertainEdits).toHaveLength(1)
      expect(second.result.current.uncertainEdits).toHaveLength(1)
      expect(first.result.current.isPersistenceUnavailable).toBe(true)
      expect(second.result.current.isPersistenceUnavailable).toBe(true)
    } finally {
      setItem.mockRestore()
    }

    expect(readStoredEdits()).toEqual([])
  })

  it('falha de leitura expõe persistência indisponível sem perder o bloqueio em memória', () => {
    const getItem = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('SecurityError')
      })

    try {
      const { result } = renderHook(() => useContestTopicUncertainEdits())

      expect(result.current.isPersistenceUnavailable).toBe(true)

      act(() => {
        result.current.registerEditUncertain(record)
      })

      expect(result.current.uncertainEdits).toHaveLength(1)
      expect(result.current.isPersistenceUnavailable).toBe(true)
    } finally {
      getItem.mockRestore()
    }
  })
})
