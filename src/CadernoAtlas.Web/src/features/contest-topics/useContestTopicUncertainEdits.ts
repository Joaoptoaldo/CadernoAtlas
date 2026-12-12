import { useState, useCallback, useEffect } from 'react'
import type { ConcursoTopicoRequest } from './contestTopicTypes'

// Registro de uma edição de tópico cujo resultado não pôde ser
// confirmado. Espelha o mecanismo de
// useContestDisciplineUncertainEdits.ts: o registro vive em
// sessionStorage, ou seja, permite recuperar a edição pendente
// durante a sessão da aba (inclusive após recarregar a página),
// mas não é persistência permanente. `requested` preserva os
// valores normalizados enviados no PUT original, necessários para
// comparar com os dados atuais na reconciliação.
export interface UncertainTopicEdit {
  concursoId: number
  disciplinaId: number
  topicoId: number
  topicDescricao: string
  requested: ConcursoTopicoRequest
  operation: 'edit'
  timestamp: number
}

const STORAGE_KEY = 'cadernoatlas:uncertain-topic-edits'

// Falha de leitura/gravação do sessionStorage: o acompanhamento
// passa a existir só em memória nesta montagem. O estado é
// exposto (isPersistenceUnavailable) para a interface não prometer
// recuperação após recarregar a página. Uma vez detectada a
// falha, o storage não é relido: ele pode conter um valor antigo
// que ressuscitaria registros já liberados ou apagaria pendências
// só em memória.
//
// Limitação aceita (latch), como nas exclusões: a
// indisponibilidade não é reavaliada nesta sessão, mesmo que uma
// gravação posterior volte a funcionar e persista de fato.
// Limpar o latch exigiria reler o storage e reconciliar com a
// memória, com risco de ressuscitar registros removidos só em
// memória; por isso o aviso da interface é condicional ("pode
// não ter sido gravado") e só recarregar a página reavalia o
// armazenamento.
let persistenceUnavailable = false

let memoryCache: UncertainTopicEdit[] = []

const listeners = new Set<() => void>()

function notifyListeners(): void {
  listeners.forEach((listener) => listener())
}

function isValidRequested(
  item: unknown,
): item is ConcursoTopicoRequest {
  if (typeof item !== 'object' || item === null) return false

  const candidate = item as Record<string, unknown>

  const descricao =
    typeof candidate.descricao === 'string'
      ? candidate.descricao.trim()
      : ''

  return (
    descricao.length >= 2 &&
    descricao.length <= 500 &&
    typeof candidate.ordem === 'number' &&
    Number.isInteger(candidate.ordem) &&
    candidate.ordem >= 0 &&
    candidate.ordem <= 2_147_483_647 &&
    (candidate.topicoPaiId === null ||
      (typeof candidate.topicoPaiId === 'number' &&
        Number.isInteger(candidate.topicoPaiId) &&
        candidate.topicoPaiId > 0)) &&
    (candidate.status === 'Pendente' ||
      candidate.status === 'Estudando' ||
      candidate.status === 'Estudado' ||
      candidate.status === 'Revisar')
  )
}

function isValidUncertainTopicEdit(
  item: unknown,
): item is UncertainTopicEdit {
  if (typeof item !== 'object' || item === null) return false

  const candidate = item as Record<string, unknown>

  return (
    typeof candidate.concursoId === 'number' &&
    Number.isInteger(candidate.concursoId) &&
    candidate.concursoId > 0 &&
    typeof candidate.disciplinaId === 'number' &&
    Number.isInteger(candidate.disciplinaId) &&
    candidate.disciplinaId > 0 &&
    typeof candidate.topicoId === 'number' &&
    Number.isInteger(candidate.topicoId) &&
    candidate.topicoId > 0 &&
    typeof candidate.topicDescricao === 'string' &&
    candidate.topicDescricao.length > 0 &&
    isValidRequested(candidate.requested) &&
    candidate.operation === 'edit' &&
    typeof candidate.timestamp === 'number' &&
    Number.isFinite(candidate.timestamp)
  )
}

function sameEdits(
  first: UncertainTopicEdit[],
  second: UncertainTopicEdit[],
): boolean {
  return (
    first.length === second.length &&
    first.every((edit, index) => {
      const other = second[index]

      return (
        edit.concursoId === other.concursoId &&
        edit.disciplinaId === other.disciplinaId &&
        edit.topicoId === other.topicoId &&
        edit.topicDescricao === other.topicDescricao &&
        edit.requested.descricao === other.requested.descricao &&
        edit.requested.ordem === other.requested.ordem &&
        edit.requested.topicoPaiId === other.requested.topicoPaiId &&
        edit.requested.status === other.requested.status &&
        edit.operation === other.operation &&
        edit.timestamp === other.timestamp
      )
    })
  )
}

function loadFromStorage(): UncertainTopicEdit[] {
  if (persistenceUnavailable) {
    return memoryCache
  }

  try {
    const stored = sessionStorage.getItem(STORAGE_KEY)

    if (!stored) {
      return memoryCache
    }

    const parsed = JSON.parse(stored)

    if (!Array.isArray(parsed)) {
      persistenceUnavailable = true
      return memoryCache
    }

    if (Array.isArray(parsed)) {
      // Deduplica por identidade (concurso+disciplina+tópico),
      // como nas exclusões: mantém o primeiro de cada identidade.
      const seen = new Set<string>()
      const valid = parsed
        .filter(isValidUncertainTopicEdit)
        .filter((edit) => {
          const key = `${edit.concursoId}:${edit.disciplinaId}:${edit.topicoId}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })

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
    // Leitura ou parsing falhou: preserva memoryCache e expõe a
    // persistência como indisponível, sem falsa garantia de
    // recuperação após recarregar.
    persistenceUnavailable = true
  }

  return memoryCache
}

function saveToStorage(
  edits: UncertainTopicEdit[],
): void {
  memoryCache = edits

  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(edits))
  } catch {
    // Gravação falhou: o registro vive só em memória nesta
    // montagem; a interface deve comunicar isso ao usuário.
    persistenceUnavailable = true
  }

  notifyListeners()
}

// Somente para testes: limpa a coleção e reseta o latch de
// indisponibilidade. Nenhum código de produção chama esta
// função — em produção, registros só saem por reconciliação, e
// o latch só reseta ao recarregar.
export function clearAllUncertainTopicEdits(): void {
  memoryCache = []

  try {
    sessionStorage.removeItem(STORAGE_KEY)
    persistenceUnavailable = false
  } catch {
    persistenceUnavailable = true
  }

  notifyListeners()
}

export function useContestTopicUncertainEdits() {
  const [uncertainEdits, setUncertainEdits] = useState<
    UncertainTopicEdit[]
  >(() => loadFromStorage())
  const [isPersistenceUnavailable, setIsPersistenceUnavailable] =
    useState<boolean>(() => persistenceUnavailable)

  // Outra instância do hook registrando/limpando reflete nesta:
  // o listener relê a coleção (storage/cache) e atualiza o valor,
  // não só força um novo render com o valor antigo.
  const syncFromStorage = useCallback(() => {
    setIsPersistenceUnavailable(persistenceUnavailable)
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
        UncertainTopicEdit,
        'operation' | 'timestamp'
      >,
    ): void => {
      const current = loadFromStorage()

      const exists = current.some(
        (edit) =>
          edit.concursoId === record.concursoId &&
          edit.disciplinaId === record.disciplinaId &&
          edit.topicoId === record.topicoId,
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
    (
      concursoId: number,
      disciplinaId: number,
      topicoId: number,
    ): void => {
      const current = loadFromStorage()
      const next = current.filter(
        (edit) =>
          !(
            edit.concursoId === concursoId &&
            edit.disciplinaId === disciplinaId &&
            edit.topicoId === topicoId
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
    (
      concursoId: number,
      disciplinaId: number,
      topicoId: number,
    ): boolean => {
      const current = loadFromStorage()

      return current.some(
        (edit) =>
          edit.concursoId === concursoId &&
          edit.disciplinaId === disciplinaId &&
          edit.topicoId === topicoId,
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
    isPersistenceUnavailable,
  }
}
