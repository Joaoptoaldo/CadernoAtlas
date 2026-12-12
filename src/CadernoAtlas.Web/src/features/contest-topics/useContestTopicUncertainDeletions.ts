import { useState, useCallback, useEffect } from 'react'

// Registro de uma exclusão de tópico cujo resultado não pôde ser
// confirmado. Espelha o mecanismo de
// features/contest-disciplines/useContestDisciplineUncertainDeletions.ts:
// o registro vive em sessionStorage, ou seja, permite recuperar a
// exclusão pendente durante a sessão da aba (inclusive após
// recarregar a página), mas não é persistência permanente.
//
// A operação é identificada pelo conjunto concursoId + disciplinaId +
// topicoId, porque a consulta individual de reconciliação depende dos
// três identificadores. A exclusão considera a cascata inteira: o
// registro é só do tópico pai e nenhum descendente é excluído
// individualmente.
export interface UncertainTopicDeletion {
  concursoId: number
  disciplinaId: number
  topicoId: number
  descricao: string
  ordem: number
  operation: 'delete'
  timestamp: number
}

const STORAGE_KEY = 'cadernoatlas:uncertain-topic-deletions'

let memoryCache: UncertainTopicDeletion[] = []

const listeners = new Set<() => void>()

function notifyListeners(): void {
  listeners.forEach((listener) => listener())
}

function isPositiveInteger(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value > 0
  )
}

function isValidUncertainTopicDeletion(
  item: unknown,
): item is UncertainTopicDeletion {
  if (typeof item !== 'object' || item === null) return false

  const candidate = item as Record<string, unknown>

  return (
    isPositiveInteger(candidate.concursoId) &&
    isPositiveInteger(candidate.disciplinaId) &&
    isPositiveInteger(candidate.topicoId) &&
    typeof candidate.descricao === 'string' &&
    candidate.descricao.length > 0 &&
    typeof candidate.ordem === 'number' &&
    Number.isInteger(candidate.ordem) &&
    candidate.ordem >= 0 &&
    candidate.operation === 'delete' &&
    typeof candidate.timestamp === 'number' &&
    Number.isFinite(candidate.timestamp)
  )
}

function loadFromStorage(): UncertainTopicDeletion[] {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY)

    if (!stored) {
      return memoryCache
    }

    const parsed = JSON.parse(stored)

    if (Array.isArray(parsed)) {
      // Deduplica por identidade (concurso+disciplina+tópico):
      // registros repetidos no storage gerariam banners com a
      // mesma key. Mantém o primeiro de cada identidade.
      const seen = new Set<string>()
      const valid = parsed
        .filter(isValidUncertainTopicDeletion)
        .filter((deletion) => {
          const key = `${deletion.concursoId}:${deletion.disciplinaId}:${deletion.topicoId}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
      memoryCache = valid
      return valid
    }
  } catch {
    // Ignora erros de parsing ou storage indisponível; preserva memoryCache
  }

  return memoryCache
}

function saveToStorage(deletions: UncertainTopicDeletion[]): void {
  memoryCache = deletions

  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(deletions))
  } catch {
    // Ignora erros de storage
  }

  notifyListeners()
}

export function clearAllUncertainTopicDeletions(): void {
  memoryCache = []

  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignora erros de storage
  }

  notifyListeners()
}

export function useContestTopicUncertainDeletions() {
  const [uncertainDeletions, setUncertainDeletions] = useState<
    UncertainTopicDeletion[]
  >(() => loadFromStorage())

  // Outra instância do hook registrando/limpando reflete nesta:
  // o listener relê a coleção (storage/cache) e atualiza o valor,
  // não só força um novo render com o valor antigo.
  const syncFromStorage = useCallback(() => {
    setUncertainDeletions((previous) => {
      const next = loadFromStorage()

      return next === previous ? previous : next
    })
  }, [])

  useEffect(() => {
    listeners.add(syncFromStorage)

    return () => {
      listeners.delete(syncFromStorage)
    }
  }, [syncFromStorage])

  const registerDeleteUncertain = useCallback(
    (
      record: Omit<UncertainTopicDeletion, 'operation' | 'timestamp'>,
    ): void => {
      const current = loadFromStorage()

      const exists = current.some(
        (deletion) =>
          deletion.concursoId === record.concursoId &&
          deletion.disciplinaId === record.disciplinaId &&
          deletion.topicoId === record.topicoId,
      )

      if (exists) return

      const next = [
        ...current,
        { ...record, operation: 'delete' as const, timestamp: Date.now() },
      ]

      // Persistir e notificar fora da função de atualização do React.
      saveToStorage(next)
      setUncertainDeletions(next)
    },
    [],
  )

  const clearDeleteUncertain = useCallback(
    (concursoId: number, disciplinaId: number, topicoId: number): void => {
      const current = loadFromStorage()
      const next = current.filter(
        (deletion) =>
          !(
            deletion.concursoId === concursoId &&
            deletion.disciplinaId === disciplinaId &&
            deletion.topicoId === topicoId
          ),
      )

      if (next.length === current.length) return

      // Persistir e notificar fora da função de atualização do React.
      saveToStorage(next)
      setUncertainDeletions(next)
    },
    [],
  )

  const isDeleteUncertain = useCallback(
    (concursoId: number, disciplinaId: number, topicoId: number): boolean => {
      const current = loadFromStorage()

      return current.some(
        (deletion) =>
          deletion.concursoId === concursoId &&
          deletion.disciplinaId === disciplinaId &&
          deletion.topicoId === topicoId,
      )
    },
    [],
  )

  const hasAnyDeleteUncertain =
    uncertainDeletions.length > 0 || loadFromStorage().length > 0

  return {
    uncertainDeletions,
    registerDeleteUncertain,
    clearDeleteUncertain,
    isDeleteUncertain,
    hasAnyDeleteUncertain,
  }
}
