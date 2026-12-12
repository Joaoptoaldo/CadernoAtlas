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

// Falha de leitura/gravação do sessionStorage: o acompanhamento
// passa a existir só em memória nesta montagem. O estado é
// exposto (isPersistenceUnavailable) para a interface não prometer
// recuperação após recarregar a página. Uma vez detectada a
// falha, o storage não é relido: ele pode conter um valor antigo
// que ressuscitaria registros já liberados ou apagaria pendências
// só em memória.
//
// Limitação aceita (latch): a indisponibilidade não é reavaliada
// nesta sessão, mesmo que uma gravação posterior volte a
// funcionar e persista de fato. Limpar o latch exigiria reler o
// storage e reconciliar com a memória, com risco de ressuscitar
// registros removidos só em memória; por isso o aviso da
// interface é condicional ("pode não ter sido gravado") e só
// recarregar a página reavalia o armazenamento.
let persistenceUnavailable = false

// Maior timestamp de registro já visto nesta sessão (gravado ou
// carregado). Novos registros recebem timestamp estritamente
// maior: o timestamp identifica a instância do registro para a
// reconciliação/liberação, e uma nova exclusão incerta do mesmo
// tópico nunca pode herdar o resultado da anterior, nem se
// surgir no mesmo milissegundo em que ela foi liberada.
let lastRecordTimestamp = 0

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
      for (const deletion of valid) {
        if (deletion.timestamp > lastRecordTimestamp) {
          lastRecordTimestamp = deletion.timestamp
        }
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

function saveToStorage(deletions: UncertainTopicDeletion[]): void {
  memoryCache = deletions

  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(deletions))
  } catch {
    // Gravação falhou: o registro vive só em memória nesta
    // montagem; a interface deve comunicar isso ao usuário.
    persistenceUnavailable = true
  }

  notifyListeners()
}

// Somente para testes: limpa a coleção e reseta o latch de
// indisponibilidade. Nenhum código de produção chama esta
// função — em produção, registros só saem por reconciliação ou
// liberação explícita, e o latch só reseta ao recarregar.
export function clearAllUncertainTopicDeletions(): void {
  memoryCache = []

  try {
    sessionStorage.removeItem(STORAGE_KEY)
    persistenceUnavailable = false
  } catch {
    persistenceUnavailable = true
  }

  notifyListeners()
}

export function useContestTopicUncertainDeletions() {
  const [uncertainDeletions, setUncertainDeletions] = useState<
    UncertainTopicDeletion[]
  >(() => loadFromStorage())
  const [isPersistenceUnavailable, setIsPersistenceUnavailable] =
    useState<boolean>(() => persistenceUnavailable)

  // Outra instância do hook registrando/limpando reflete nesta:
  // o listener relê a coleção (storage/cache) e atualiza o valor,
  // não só força um novo render com o valor antigo.
  const syncFromStorage = useCallback(() => {
    setIsPersistenceUnavailable(persistenceUnavailable)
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

  // Devolve o registro vigente para o chamador amarrar
  // verificação/resultado ao timestamp dele. isNew distingue o
  // registro criado agora (árvore conhecida na tentativa) de um
  // já existente, que continua exigindo consulta.
  const registerDeleteUncertain = useCallback(
    (
      record: Omit<UncertainTopicDeletion, 'operation' | 'timestamp'>,
    ): { record: UncertainTopicDeletion; isNew: boolean } => {
      const current = loadFromStorage()

      const existing = current.find(
        (deletion) =>
          deletion.concursoId === record.concursoId &&
          deletion.disciplinaId === record.disciplinaId &&
          deletion.topicoId === record.topicoId,
      )

      if (existing) return { record: existing, isNew: false }

      lastRecordTimestamp = Math.max(Date.now(), lastRecordTimestamp + 1)

      const registered: UncertainTopicDeletion = {
        ...record,
        operation: 'delete',
        timestamp: lastRecordTimestamp,
      }
      const next = [...current, registered]

      // Persistir e notificar fora da função de atualização do React.
      saveToStorage(next)
      setUncertainDeletions(next)

      return { record: registered, isNew: true }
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
    isPersistenceUnavailable,
  }
}
