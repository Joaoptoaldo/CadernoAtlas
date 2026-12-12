import { useState, useCallback, useEffect } from 'react'
import type { ConcursoDisciplinaRequest } from './contestDisciplineTypes'

// Registro de uma edição de disciplina cujo resultado não pôde ser
// confirmado. Espelha o mecanismo de
// useContestDisciplineUncertainEdits.ts: o registro vive em
// sessionStorage, ou seja, permite recuperar a edição pendente
// durante a sessão da aba (inclusive após recarregar a página),
// mas não é persistência permanente. `requested` preserva os
// valores normalizados enviados no PUT original, necessários para
// comparar com os dados atuais e para uma reaplicação manual.
export interface UncertainDisciplineEdit {
  concursoId: number
  disciplineId: number
  disciplineName: string
  requested: ConcursoDisciplinaRequest
  operation: 'edit'
  timestamp: number
}

const STORAGE_KEY = 'cadernoatlas:uncertain-discipline-edits'

let memoryCache: UncertainDisciplineEdit[] = []

const listeners = new Set<() => void>()

function notifyListeners(): void {
  listeners.forEach((listener) => listener())
}

function isValidRequested(
  item: unknown,
): item is ConcursoDisciplinaRequest {
  if (typeof item !== 'object' || item === null) return false

  const candidate = item as Record<string, unknown>

  return (
    typeof candidate.nome === 'string' &&
    candidate.nome.trim().length > 0 &&
    typeof candidate.ordem === 'number' &&
    Number.isInteger(candidate.ordem)
  )
}

function isValidUncertainDisciplineEdit(
  item: unknown,
): item is UncertainDisciplineEdit {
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
    isValidRequested(candidate.requested) &&
    candidate.operation === 'edit' &&
    typeof candidate.timestamp === 'number' &&
    Number.isFinite(candidate.timestamp)
  )
}

function sameEdits(
  first: UncertainDisciplineEdit[],
  second: UncertainDisciplineEdit[],
): boolean {
  return (
    first.length === second.length &&
    first.every((edit, index) => {
      const other = second[index]

      return (
        edit.concursoId === other.concursoId &&
        edit.disciplineId === other.disciplineId &&
        edit.disciplineName === other.disciplineName &&
        edit.requested.nome === other.requested.nome &&
        edit.requested.ordem === other.requested.ordem &&
        edit.operation === other.operation &&
        edit.timestamp === other.timestamp
      )
    })
  )
}

function loadFromStorage(): UncertainDisciplineEdit[] {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY)

    if (!stored) {
      return memoryCache
    }

    const parsed = JSON.parse(stored)

    if (Array.isArray(parsed)) {
      const valid = parsed.filter(isValidUncertainDisciplineEdit)

      // Referência estável quando o conteúdo não mudou: cada
      // parse cria um array novo, e devolver referências novas a
      // cada leitura faria os listeners atualizarem o estado sem
      // necessidade (risco de loop de render).
      if (sameEdits(valid, memoryCache)) {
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
  edits: UncertainDisciplineEdit[],
): void {
  memoryCache = edits

  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(edits))
  } catch {
    // Ignora erros de storage
  }

  notifyListeners()
}

export function clearAllUncertainDisciplineEdits(): void {
  memoryCache = []

  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignora erros de storage
  }

  notifyListeners()
}

export function useContestDisciplineUncertainEdits() {
  const [uncertainEdits, setUncertainEdits] = useState<
    UncertainDisciplineEdit[]
  >(() => loadFromStorage())

  // Outra instância do hook registrando/limpando reflete nesta:
  // o listener relê a coleção (storage/cache) e atualiza o valor,
  // não só força um novo render com o valor antigo.
  const syncFromStorage = useCallback(() => {
    setUncertainEdits((previous) => {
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

  const registerEditUncertain = useCallback(
    (
      record: Omit<
        UncertainDisciplineEdit,
        'operation' | 'timestamp'
      >,
    ): void => {
      const current = loadFromStorage()

      const exists = current.some(
        (edit) =>
          edit.concursoId === record.concursoId &&
          edit.disciplineId === record.disciplineId,
      )

      if (exists) return

      const next = [
        ...current,
        { ...record, operation: 'edit' as const, timestamp: Date.now() },
      ]

      // Persistir e notificar fora da função de atualização do React.
      saveToStorage(next)
      setUncertainEdits(next)
    },
    [],
  )

  const clearEditUncertain = useCallback(
    (concursoId: number, disciplineId: number): void => {
      const current = loadFromStorage()
      const next = current.filter(
        (edit) =>
          !(
            edit.concursoId === concursoId &&
            edit.disciplineId === disciplineId
          ),
      )

      if (next.length === current.length) return

      // Persistir e notificar fora da função de atualização do React.
      saveToStorage(next)
      setUncertainEdits(next)
    },
    [],
  )

  const isEditUncertain = useCallback(
    (concursoId: number, disciplineId: number): boolean => {
      const current = loadFromStorage()

      return current.some(
        (edit) =>
          edit.concursoId === concursoId &&
          edit.disciplineId === disciplineId,
      )
    },
    [],
  )

  const hasAnyEditUncertain =
    uncertainEdits.length > 0 || loadFromStorage().length > 0

  return {
    uncertainEdits,
    registerEditUncertain,
    clearEditUncertain,
    isEditUncertain,
    hasAnyEditUncertain,
  }
}
