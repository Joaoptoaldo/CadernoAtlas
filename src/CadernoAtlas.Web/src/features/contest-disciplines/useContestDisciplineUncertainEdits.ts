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

// Falha de leitura/gravação do sessionStorage: o acompanhamento
// passa a existir só em memória nesta montagem. O estado é
// exposto (isPersistenceUnavailable) para a interface não prometer
// recuperação após recarregar a página. Uma vez detectada a
// falha, o storage não é relido: ele pode conter um valor antigo
// que ressuscitaria registros já removidos ou apagaria pendências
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
      // Estrutura incompatível: não presumir que nenhuma
      // pendência existe; preserva a memória e expõe a falha.
      persistenceUnavailable = true
      return memoryCache
    }

    // Deduplica por identidade (concurso+disciplina): registros
    // repetidos no storage gerariam avisos com a mesma key.
    // Mantém o primeiro de cada identidade.
    const seen = new Set<string>()
    const valid = parsed
      .filter(isValidUncertainDisciplineEdit)
      .filter((edit) => {
        const key = `${edit.concursoId}:${edit.disciplineId}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })

    if (valid.length !== parsed.length) {
      // Registros descartados na validação/deduplicação: a
      // coleção recuperada pode estar incompleta, então a
      // persistência é exposta como indisponível em vez de
      // prometer recuperação total após recarregar.
      persistenceUnavailable = true
    }

    // Referência estável quando o conteúdo não mudou: cada
    // parse cria um array novo, e devolver referências novas a
    // cada leitura faria os listeners atualizarem o estado sem
    // necessidade (risco de loop de render).
    if (sameEdits(valid, memoryCache)) {
      return memoryCache
    }

    memoryCache = valid
    return valid
  } catch {
    // Leitura ou parsing falhou: preserva memoryCache e expõe a
    // persistência como indisponível, sem falsa garantia de
    // recuperação após recarregar.
    persistenceUnavailable = true
  }

  return memoryCache
}

// Leitura fora de render (register*/clear*/is*Uncertain): se ela
// detectar a falha e ativar o latch, os listeners são notificados
// para o indicador das instâncias montadas atualizar na hora —
// sem isso, uma falha de leitura surgida no meio da sessão só
// apareceria no próximo save. Não notificar de dentro de
// loadFromStorage: ele também é chamado durante render
// (hasAny*Uncertain) e no inicializador de useState, e notificar
// ali dispararia setState em outras instâncias durante o render.
function loadOutsideRender(): UncertainDisciplineEdit[] {
  const wasUnavailable = persistenceUnavailable
  const current = loadFromStorage()

  if (!wasUnavailable && persistenceUnavailable) {
    notifyListeners()
  }

  return current
}

function saveToStorage(
  edits: UncertainDisciplineEdit[],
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
// função — em produção, registros só saem por reconciliação ou
// decisão explícita, e o latch só reseta ao recarregar. Se a
// remoção falhar, o latch permanece: a exceção não pode ser
// interpretada como persistência recuperada.
export function clearAllUncertainDisciplineEdits(): void {
  memoryCache = []

  try {
    sessionStorage.removeItem(STORAGE_KEY)
    persistenceUnavailable = false
  } catch {
    persistenceUnavailable = true
  }

  notifyListeners()
}

export function useContestDisciplineUncertainEdits() {
  const [uncertainEdits, setUncertainEdits] = useState<
    UncertainDisciplineEdit[]
  >(() => loadFromStorage())
  // Inicializado depois da primeira leitura: se ela falhou, o
  // latch já está ativo e o indicador nasce verdadeiro.
  const [isPersistenceUnavailable, setIsPersistenceUnavailable] =
    useState<boolean>(() => persistenceUnavailable)

  // Outra instância do hook registrando/limpando reflete nesta:
  // o listener relê a coleção (storage/cache) e atualiza o valor,
  // não só força um novo render com o valor antigo.
  const syncFromStorage = useCallback(() => {
    // A leitura vem antes do indicador: loadFromStorage pode
    // detectar a falha e ativar o latch; atualizar o indicador
    // antes dela mostraria false mesmo depois da falha.
    const next = loadFromStorage()

    setIsPersistenceUnavailable(persistenceUnavailable)
    setUncertainEdits((previous) =>
      next === previous ? previous : next,
    )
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
      const current = loadOutsideRender()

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
      const current = loadOutsideRender()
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
      const current = loadOutsideRender()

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
    // Derivado também do latch do módulo: uma falha detectada
    // durante render (hasAny*Uncertain) reflete no próximo
    // render mesmo sem notificação.
    isPersistenceUnavailable:
      isPersistenceUnavailable || persistenceUnavailable,
  }
}
