import { useState, useCallback, useEffect } from 'react'

// Registro de uma exclusão de disciplina cujo resultado não pôde ser
// confirmado. Espelha o mecanismo de
// features/study-sessions/useStudySessionUncertainDeletions.ts:
// o registro vive em sessionStorage, ou seja, permite recuperar a
// exclusão pendente durante a sessão da aba (inclusive após
// recarregar a página), mas não é persistência permanente.
export interface UncertainDisciplineDeletion {
  concursoId: number
  disciplineId: number
  disciplineName: string
  ordem: number
  operation: 'delete'
  timestamp: number
}

const STORAGE_KEY = 'cadernoatlas:uncertain-discipline-deletions'

let memoryCache: UncertainDisciplineDeletion[] = []

const listeners = new Set<() => void>()

function notifyListeners(): void {
  listeners.forEach((listener) => listener())
}

function isValidUncertainDisciplineDeletion(
  item: unknown,
): item is UncertainDisciplineDeletion {
  if (typeof item !== 'object' || item === null) return false

  const candidate = item as Record<string, unknown>

  return (
    typeof candidate.concursoId === 'number' &&
    Number.isInteger(candidate.concursoId) &&
    candidate.concursoId > 0 &&
    typeof candidate.disciplineId === 'number' &&
    Number.isInteger(candidate.disciplineId) &&
    candidate.disciplineId > 0 &&
    typeof candidate.disciplineName === 'string' &&
    candidate.disciplineName.length > 0 &&
    typeof candidate.ordem === 'number' &&
    Number.isInteger(candidate.ordem) &&
    candidate.operation === 'delete' &&
    typeof candidate.timestamp === 'number' &&
    Number.isFinite(candidate.timestamp)
  )
}

function sameDeletions(
  first: UncertainDisciplineDeletion[],
  second: UncertainDisciplineDeletion[],
): boolean {
  return (
    first.length === second.length &&
    first.every((deletion, index) => {
      const other = second[index]

      return (
        deletion.concursoId === other.concursoId &&
        deletion.disciplineId === other.disciplineId &&
        deletion.disciplineName === other.disciplineName &&
        deletion.ordem === other.ordem &&
        deletion.operation === other.operation &&
        deletion.timestamp === other.timestamp
      )
    })
  )
}

function loadFromStorage(): UncertainDisciplineDeletion[] {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY)

    if (!stored) {
      return memoryCache
    }

    const parsed = JSON.parse(stored)

    if (Array.isArray(parsed)) {
      const valid = parsed.filter(isValidUncertainDisciplineDeletion)

      // Referência estável quando o conteúdo não mudou: cada
      // parse cria um array novo, e devolver referências novas a
      // cada leitura faria os listeners atualizarem o estado sem
      // necessidade (risco de loop de render).
      if (sameDeletions(valid, memoryCache)) {
        return memoryCache
      }

      memoryCache = valid
      return valid
    }
  } catch {
    // Ignora erros de parsing ou storage indisponível; preserva memoryCache
  }

  return memoryCache
}

function saveToStorage(
  deletions: UncertainDisciplineDeletion[],
): void {
  memoryCache = deletions

  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(deletions))
  } catch {
    // Ignora erros de storage
  }

  notifyListeners()
}

export function clearAllUncertainDisciplineDeletions(): void {
  memoryCache = []

  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignora erros de storage
  }

  notifyListeners()
}

export function useContestDisciplineUncertainDeletions() {
  const [uncertainDeletions, setUncertainDeletions] = useState<
    UncertainDisciplineDeletion[]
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
      record: Omit<
        UncertainDisciplineDeletion,
        'operation' | 'timestamp'
      >,
    ): void => {
      const current = loadFromStorage()

      const exists = current.some(
        (deletion) =>
          deletion.concursoId === record.concursoId &&
          deletion.disciplineId === record.disciplineId,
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
    (concursoId: number, disciplineId: number): void => {
      const current = loadFromStorage()
      const next = current.filter(
        (deletion) =>
          !(
            deletion.concursoId === concursoId &&
            deletion.disciplineId === disciplineId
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
    (concursoId: number, disciplineId: number): boolean => {
      const current = loadFromStorage()

      return current.some(
        (deletion) =>
          deletion.concursoId === concursoId &&
          deletion.disciplineId === disciplineId,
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
