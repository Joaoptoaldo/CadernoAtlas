import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearAllUncertainTopicDeletions,
  useContestTopicUncertainDeletions,
} from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions'

const storageKey = 'cadernoatlas:uncertain-topic-deletions'

const record = {
  concursoId: 10,
  disciplinaId: 2,
  topicoId: 1,
  descricao: 'Direito Constitucional',
  ordem: 0,
}

beforeEach(() => {
  clearAllUncertainTopicDeletions()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  clearAllUncertainTopicDeletions()
  sessionStorage.clear()
  vi.clearAllMocks()
})

function readStoredDeletions() {
  const stored = sessionStorage.getItem(storageKey)

  return stored ? JSON.parse(stored) : []
}

describe('useContestTopicUncertainDeletions', () => {
  it('registra a exclusão incerta e a persiste em sessionStorage', () => {
    const { result } = renderHook(() =>
      useContestTopicUncertainDeletions(),
    )

    expect(result.current.uncertainDeletions).toEqual([])
    expect(result.current.hasAnyDeleteUncertain).toBe(false)

    act(() => {
      result.current.registerDeleteUncertain(record)
    })

    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({ ...record, operation: 'delete' }),
    ])
    expect(result.current.hasAnyDeleteUncertain).toBe(true)
    expect(result.current.isDeleteUncertain(10, 2, 1)).toBe(true)
    expect(readStoredDeletions()).toEqual([
      expect.objectContaining({ ...record, operation: 'delete' }),
    ])
  })

  it('não duplica o registro do mesmo tópico', () => {
    const { result } = renderHook(() =>
      useContestTopicUncertainDeletions(),
    )

    act(() => {
      result.current.registerDeleteUncertain(record)
      result.current.registerDeleteUncertain(record)
    })

    expect(result.current.uncertainDeletions).toHaveLength(1)
    expect(readStoredDeletions()).toHaveLength(1)
  })

  it('recupera o registro após desmontar e montar novamente', () => {
    const firstRender = renderHook(() =>
      useContestTopicUncertainDeletions(),
    )

    act(() => {
      firstRender.result.current.registerDeleteUncertain(record)
    })

    firstRender.unmount()

    const secondRender = renderHook(() =>
      useContestTopicUncertainDeletions(),
    )

    expect(secondRender.result.current.uncertainDeletions).toEqual([
      expect.objectContaining({ ...record, operation: 'delete' }),
    ])
    expect(secondRender.result.current.isDeleteUncertain(10, 2, 1)).toBe(true)
  })

  it('limpa somente o registro reconciliado', () => {
    const otherRecord = {
      concursoId: 10,
      disciplinaId: 2,
      topicoId: 3,
      descricao: 'Direito Administrativo',
      ordem: 1,
    }

    const { result } = renderHook(() =>
      useContestTopicUncertainDeletions(),
    )

    act(() => {
      result.current.registerDeleteUncertain(record)
      result.current.registerDeleteUncertain(otherRecord)
    })

    expect(result.current.uncertainDeletions).toHaveLength(2)

    act(() => {
      result.current.clearDeleteUncertain(10, 2, 1)
    })

    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({ topicoId: 3 }),
    ])
    expect(result.current.isDeleteUncertain(10, 2, 1)).toBe(false)
    expect(result.current.isDeleteUncertain(10, 2, 3)).toBe(true)
    expect(readStoredDeletions()).toHaveLength(1)
  })

  it('isola o registro por concurso, disciplina e tópico', () => {
    const { result } = renderHook(() =>
      useContestTopicUncertainDeletions(),
    )

    act(() => {
      result.current.registerDeleteUncertain(record)
    })

    expect(result.current.isDeleteUncertain(10, 2, 1)).toBe(true)
    expect(result.current.isDeleteUncertain(20, 2, 1)).toBe(false)
    expect(result.current.isDeleteUncertain(10, 3, 1)).toBe(false)
    expect(result.current.isDeleteUncertain(10, 2, 2)).toBe(false)

    // Limpar com outra identidade não remove o registro.
    act(() => {
      result.current.clearDeleteUncertain(10, 3, 1)
    })

    expect(result.current.uncertainDeletions).toHaveLength(1)
  })

  it('ignora registros inválidos gravados em sessionStorage', () => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([
        { ...record, operation: 'delete', timestamp: Date.now() },
        { concursoId: '10', disciplinaId: 2, topicoId: 2 },
        null,
        { ...record, topicoId: 4, ordem: -1, operation: 'delete', timestamp: Date.now() },
      ]),
    )

    const { result } = renderHook(() =>
      useContestTopicUncertainDeletions(),
    )

    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({ topicoId: 1 }),
    ])
  })

  it('recupera a partir de sessionStorage após recarregar os módulos', async () => {
    // Escreve diretamente em sessionStorage, sem passar por
    // registerDeleteUncertain: a recuperação não pode vir do cache
    // em memória, que é descartado junto com os módulos.
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([
        { ...record, operation: 'delete', timestamp: Date.now() },
      ]),
    )

    vi.resetModules()

    const { useContestTopicUncertainDeletions: freshHook } = await import(
      '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions'
    )

    const { result } = renderHook(() => freshHook())

    expect(result.current.uncertainDeletions).toEqual([
      expect.objectContaining({ ...record, operation: 'delete' }),
    ])
    expect(result.current.isDeleteUncertain(10, 2, 1)).toBe(true)
  })
  it('sincroniza a coleção entre instâncias do hook', () => {
    const first = renderHook(() => useContestTopicUncertainDeletions())
    const second = renderHook(() => useContestTopicUncertainDeletions())

    act(() => {
      first.result.current.registerDeleteUncertain(record)
    })

    expect(second.result.current.uncertainDeletions).toEqual([
      expect.objectContaining({ ...record, operation: 'delete' }),
    ])

    act(() => {
      second.result.current.clearDeleteUncertain(10, 2, 1)
    })

    expect(first.result.current.uncertainDeletions).toEqual([])
  })


  it('deduplica registros repetidos gravados em sessionStorage', () => {
    const stored = { concursoId: 10, disciplinaId: 2, topicoId: 1, descricao: 'Direito Constitucional', ordem: 0, operation: 'delete', timestamp: 1 }
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([stored, { ...stored, timestamp: 2 }]),
    )

    const { result } = renderHook(() => useContestTopicUncertainDeletions())

    expect(result.current.uncertainDeletions).toHaveLength(1)
  })

  it('falha de gravação expõe persistência indisponível e mantém o registro só em memória', () => {
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('QuotaExceededError')
      })

    try {
      const first = renderHook(() => useContestTopicUncertainDeletions())
      const second = renderHook(() => useContestTopicUncertainDeletions())

      expect(first.result.current.isPersistenceUnavailable).toBe(false)

      act(() => {
        first.result.current.registerDeleteUncertain(record)
      })

      // Registro presente e sincronizado entre instâncias, mas sem
      // falsa garantia de recuperação após recarregar.
      expect(first.result.current.uncertainDeletions).toHaveLength(1)
      expect(second.result.current.uncertainDeletions).toHaveLength(1)
      expect(first.result.current.isPersistenceUnavailable).toBe(true)
      expect(second.result.current.isPersistenceUnavailable).toBe(true)
    } finally {
      setItem.mockRestore()
    }

    expect(readStoredDeletions()).toEqual([])
  })

  it('falha de leitura expõe persistência indisponível sem perder o bloqueio em memória', () => {
    const getItem = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('SecurityError')
      })

    try {
      const { result } = renderHook(() => useContestTopicUncertainDeletions())

      expect(result.current.isPersistenceUnavailable).toBe(true)

      act(() => {
        result.current.registerDeleteUncertain(record)
      })

      expect(result.current.uncertainDeletions).toHaveLength(1)
      expect(result.current.isPersistenceUnavailable).toBe(true)
    } finally {
      getItem.mockRestore()
    }
  })

  it('novo registro do mesmo tópico recebe timestamp maior que o anterior liberado', () => {
    // Registro pré-existente (como o recuperado do storage) com
    // timestamp do instante atual: mesmo liberando e registrando
    // de novo no mesmo milissegundo, a nova instância do registro
    // é distinguível da anterior pelo timestamp.
    const seededTimestamp = Date.now()
    sessionStorage.setItem(
      storageKey,
      JSON.stringify([
        { ...record, operation: 'delete', timestamp: seededTimestamp },
      ]),
    )

    const { result } = renderHook(() =>
      useContestTopicUncertainDeletions(),
    )

    act(() => {
      result.current.clearDeleteUncertain(10, 2, 1)
    })

    let registration
    act(() => {
      registration = result.current.registerDeleteUncertain(record)
    })

    expect(registration.isNew).toBe(true)
    expect(registration.record.timestamp).toBeGreaterThan(seededTimestamp)
    expect(result.current.uncertainDeletions).toEqual([registration.record])
  })
})
