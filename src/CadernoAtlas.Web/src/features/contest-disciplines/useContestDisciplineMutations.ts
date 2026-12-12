import { useCallback, useRef, useState } from 'react'
import {
  apiDelete,
  apiGet,
  apiPost,
  apiPut,
  isHttpError,
} from '../../apiClient'
import { MutationSyncError } from '../shared/mutationOutcome'
import type {
  ConcursoDisciplina,
  ConcursoDisciplinaRequest,
} from './contestDisciplineTypes'
import {
  useContestDisciplineUncertainDeletions,
  type UncertainDisciplineDeletion,
} from './useContestDisciplineUncertainDeletions'

interface UseContestDisciplineMutationsOptions {
  concursoId: number
  apiGet?: typeof apiGet
  apiPost?: typeof apiPost
  apiPut?: typeof apiPut
  apiDelete?: typeof apiDelete
}

export type DisciplineMutationMode = 'create' | 'edit' | 'delete'

export type DisciplineMutationState =
  | { status: 'idle' }
  | { status: 'submitting'; mode: DisciplineMutationMode }
  | {
      status: 'error'
      mode: DisciplineMutationMode
      message: string
    }
  | {
      status: 'uncertain'
      mode: DisciplineMutationMode
      message: string
      reconciliationError?: string
      possibleMatch?: ConcursoDisciplina
      disciplineId?: number
      disciplineName?: string
    }
  | {
      status: 'success'
      mode: 'create' | 'edit'
      discipline: ConcursoDisciplina
    }
  | {
      status: 'reconciled'
      discipline: ConcursoDisciplina
      message: string
    }
  | {
      status: 'deleted'
      disciplineId: number
      disciplineName: string
      message: string
    }
  | {
      status: 'sync-failed'
      mode: DisciplineMutationMode
      message: string
    }
  | { status: 'not-found'; message: string }

interface PendingCreate {
  mode: 'create'
  concursoId: number
  request: ConcursoDisciplinaRequest
  baselineIds: Set<number>
}

interface PendingEdit {
  mode: 'edit'
  concursoId: number
  id: number
  request: ConcursoDisciplinaRequest
}

interface PendingDelete {
  mode: 'delete'
  concursoId: number
  id: number
  nome: string
  ordem: number
}

type PendingMutation = PendingCreate | PendingEdit | PendingDelete

interface UseContestDisciplineMutationsReturn {
  state: DisciplineMutationState
  isSubmitting: boolean
  isReconciling: boolean
  createDiscipline: (
    request: ConcursoDisciplinaRequest,
  ) => Promise<ConcursoDisciplina>
  updateDiscipline: (
    id: number,
    request: ConcursoDisciplinaRequest,
  ) => Promise<ConcursoDisciplina>
  deleteDiscipline: (discipline: ConcursoDisciplina) => Promise<void>
  reconcile: () => Promise<ConcursoDisciplina | null>
  acceptPossibleMatch: () => ConcursoDisciplina | null
  reset: () => void
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

function isUncertainFailure(error: unknown): boolean {
  if (!isHttpError(error)) return true

  return error.status === 408 || error.status === 429 || error.status >= 500
}

function normalizeRequest(
  request: ConcursoDisciplinaRequest,
): ConcursoDisciplinaRequest {
  return {
    nome: request.nome.trim(),
    ordem: request.ordem,
  }
}

function matchesRequest(
  discipline: ConcursoDisciplina,
  request: ConcursoDisciplinaRequest,
): boolean {
  const expected = normalizeRequest(request)

  return (
    discipline.nome.trim() === expected.nome &&
    discipline.ordem === expected.ordem
  )
}

// Converte um registro de exclusão incerta persistido em
// sessionStorage no estado incerto e na operação pendente que a
// reconciliação precisa. Retorna null quando não há registro.
function toRestoredUncertainDelete(
  record: UncertainDisciplineDeletion | undefined,
): {
  pending: PendingDelete
  state: DisciplineMutationState
} | null {
  if (!record) return null

  return {
    pending: {
      mode: 'delete',
      concursoId: record.concursoId,
      id: record.disciplineId,
      nome: record.disciplineName,
      ordem: record.ordem,
    },
    state: {
      status: 'uncertain',
      mode: 'delete',
      message:
        'A exclusão desta disciplina não foi confirmada. Consulte a disciplina antes de decidir o próximo passo.',
      disciplineId: record.disciplineId,
      disciplineName: record.disciplineName,
    },
  }
}

export function useContestDisciplineMutations({
  concursoId,
  apiGet: requestGet = apiGet,
  apiPost: requestPost = apiPost,
  apiPut: requestPut = apiPut,
  apiDelete: requestDelete = apiDelete,
}: UseContestDisciplineMutationsOptions): UseContestDisciplineMutationsReturn {
  const listPath = `/api/concursos/${concursoId}/disciplinas`

  const {
    uncertainDeletions,
    registerDeleteUncertain,
    clearDeleteUncertain,
    isDeleteUncertain,
  } = useContestDisciplineUncertainDeletions()

  // Recupera uma exclusão incerta registrada em sessionStorage nesta
  // aba (por exemplo, após recarregar a página) e a recoloca no
  // estado incerto, sem reenviar o DELETE. A reconciliação acontece
  // somente quando o usuário escolhe consultar novamente.
  // O estado inicial é derivado diretamente do registro persistido
  // (inicialização preguiçosa); se o registro surgir depois, a
  // interface o exibe via displayState e a operação pendente é
  // preenchida preguiçosamente em ensureOperationAvailable e em
  // reconcile. Não há setState dentro de efeito nem leitura de refs
  // durante a renderização.
  const restoredDelete = toRestoredUncertainDelete(
    uncertainDeletions.find(
      (deletion) => deletion.concursoId === concursoId,
    ),
  )

  const [state, setState] = useState<DisciplineMutationState>(
    restoredDelete?.state ?? { status: 'idle' },
  )
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isReconciling, setIsReconciling] = useState(false)

  const submissionInProgressRef = useRef(false)
  const reconciliationInProgressRef = useRef(false)
  const pendingMutationRef = useRef<PendingMutation | null>(
    restoredDelete?.pending ?? null,
  )

  // Quando o estado interno ainda está ocioso mas existe um registro
  // persistido para este concurso, a interface exibe a exclusão como
  // incerta. A derivação acontece durante a renderização, sem ler
  // refs e sem setState em efeito; a operação pendente correspondente
  // só é preenchida preguiçosamente em ensureOperationAvailable e em
  // reconcile, fora da renderização.
  const displayState: DisciplineMutationState =
    state.status === 'idle' && restoredDelete
      ? restoredDelete.state
      : state

  // O estado interno pertence ao concurso exibido: ao trocar de
  // concurso sem remontar o painel, ele é ajustado durante a
  // renderização (padrão recomendado do React para ajustar estado
  // quando uma prop muda) para o estado do novo concurso — incerto
  // restaurado, quando houver registro persistido para ele, ou
  // ocioso. Nenhuma ref é lida ou escrita aqui: a operação pendente
  // de outro concurso é descartada preguiçosamente em
  // ensureOperationAvailable, reconcile e reset. Uma operação em
  // andamento não é interrompida pela troca: o ajuste é adiado até
  // ela terminar, e o resultado dela ainda é aplicado ao final.
  const [previousConcursoId, setPreviousConcursoId] = useState(concursoId)

  if (previousConcursoId !== concursoId) {
    setPreviousConcursoId(concursoId)

    if (!isSubmitting && !isReconciling) {
      const nextRestored = toRestoredUncertainDelete(
        uncertainDeletions.find(
          (deletion) => deletion.concursoId === concursoId,
        ),
      )

      setState(nextRestored?.state ?? { status: 'idle' })
    }
  }

  const ensureOperationAvailable = useCallback(() => {
    if (submissionInProgressRef.current) {
      throw new Error('Já existe uma operação de disciplina em andamento.')
    }

    if (reconciliationInProgressRef.current) {
      throw new Error('Aguarde a reconciliação em andamento.')
    }

    // Uma operação pendente de outro concurso não bloqueia o
    // concurso atual: ela é descartada aqui, e o registro
    // persistido deste concurso, se houver, é restaurado abaixo.
    if (
      pendingMutationRef.current !== null &&
      pendingMutationRef.current.concursoId !== concursoId
    ) {
      pendingMutationRef.current = null
    }

    if (pendingMutationRef.current !== null) {
      throw new Error(
        'Reconcilie a operação anterior antes de iniciar outra alteração.',
      )
    }

    // Restauração preguiçosa: se existe um registro persistido para
    // este concurso (por exemplo, após trocar de concurso sem
    // remontar o painel), ele passa a ser a operação pendente e
    // bloqueia qualquer nova alteração até ser reconciliado.
    const restored = toRestoredUncertainDelete(
      uncertainDeletions.find(
        (deletion) => deletion.concursoId === concursoId,
      ),
    )

    if (restored) {
      pendingMutationRef.current = restored.pending
      setState(restored.state)
      throw new Error(
        'Reconcilie a operação anterior antes de iniciar outra alteração.',
      )
    }
  }, [uncertainDeletions, concursoId])

  // Confere se a lista pode ser atualizada após uma mutação
  // confirmada. Se a consulta falhar, a mutação não é repetida: o
  // chamador recebe um MutationSyncError e a interface oferece
  // somente uma nova consulta.
  const verifyListRefresh = useCallback(async (): Promise<void> => {
    const disciplinas = await requestGet<ConcursoDisciplina[]>(listPath)

    if (!Array.isArray(disciplinas)) {
      throw new Error('A API retornou uma lista inválida de disciplinas.')
    }
  }, [requestGet, listPath])

  const createDiscipline = useCallback(
    async (
      request: ConcursoDisciplinaRequest,
    ): Promise<ConcursoDisciplina> => {
      ensureOperationAvailable()

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'create' })

      const normalizedRequest = normalizeRequest(request)

      try {
        // Registra os IDs existentes antes de enviar o cadastro.
        // Se a consulta falhar, o POST não será enviado.
        const existingDisciplines =
          await requestGet<ConcursoDisciplina[]>(listPath)

        if (!Array.isArray(existingDisciplines)) {
          throw new Error(
            'Não foi possível verificar a lista de disciplinas. O cadastro não foi enviado.',
          )
        }

        pendingMutationRef.current = {
          mode: 'create',
          concursoId,
          request: normalizedRequest,
          baselineIds: new Set(
            existingDisciplines.map((discipline) => discipline.id),
          ),
        }

        const discipline = await requestPost<
          ConcursoDisciplina,
          ConcursoDisciplinaRequest
        >(listPath, normalizedRequest)

        pendingMutationRef.current = null

        try {
          await verifyListRefresh()
        } catch {
          const message =
            'A disciplina foi cadastrada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.'

          setState({ status: 'sync-failed', mode: 'create', message })

          throw new MutationSyncError(message)
        }

        setState({
          status: 'success',
          mode: 'create',
          discipline,
        })

        return discipline
      } catch (error: unknown) {
        if (error instanceof MutationSyncError) throw error

        if (
          pendingMutationRef.current !== null &&
          isUncertainFailure(error)
        ) {
          setState({
            status: 'uncertain',
            mode: 'create',
            message:
              'Não foi possível confirmar o resultado do cadastro. Consulte a lista antes de decidir o próximo passo.',
          })
        } else if (isHttpError(error) && error.status === 404) {
          // O concurso foi excluído entre a abertura do painel e o
          // envio: não é falha incerta nem erro genérico, é um fato
          // terminal — o destino do cadastro não existe mais.
          pendingMutationRef.current = null
          setState({
            status: 'not-found',
            message:
              'O concurso selecionado não foi encontrado. Atualize a lista de concursos.',
          })
        } else {
          pendingMutationRef.current = null
          setState({
            status: 'error',
            mode: 'create',
            message: getErrorMessage(
              error,
              'Não foi possível cadastrar a disciplina.',
            ),
          })
        }

        throw error
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
      }
    },
    [
      ensureOperationAvailable,
      requestGet,
      requestPost,
      listPath,
      verifyListRefresh,
      concursoId,
    ],
  )

  const updateDiscipline = useCallback(
    async (
      id: number,
      request: ConcursoDisciplinaRequest,
    ): Promise<ConcursoDisciplina> => {
      ensureOperationAvailable()

      if (!Number.isInteger(id) || id <= 0) {
        throw new Error('Informe um identificador válido para a disciplina.')
      }

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'edit' })

      const normalizedRequest = normalizeRequest(request)

      pendingMutationRef.current = {
        mode: 'edit',
        concursoId,
        id,
        request: normalizedRequest,
      }

      try {
        const discipline = await requestPut<
          ConcursoDisciplina,
          ConcursoDisciplinaRequest
        >(`${listPath}/${id}`, normalizedRequest)

        pendingMutationRef.current = null

        try {
          await verifyListRefresh()
        } catch {
          const message =
            'A disciplina foi atualizada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.'

          setState({ status: 'sync-failed', mode: 'edit', message })

          throw new MutationSyncError(message)
        }

        setState({
          status: 'success',
          mode: 'edit',
          discipline,
        })

        return discipline
      } catch (error: unknown) {
        if (error instanceof MutationSyncError) throw error

        if (isUncertainFailure(error)) {
          setState({
            status: 'uncertain',
            mode: 'edit',
            message:
              'Não foi possível confirmar o resultado da edição. Consulte a disciplina antes de decidir o próximo passo.',
          })
        } else if (isHttpError(error) && error.status === 404) {
          pendingMutationRef.current = null
          setState({
            status: 'not-found',
            message: 'A disciplina não foi encontrada. Atualize a lista.',
          })
        } else {
          pendingMutationRef.current = null
          setState({
            status: 'error',
            mode: 'edit',
            message: getErrorMessage(
              error,
              'Não foi possível atualizar a disciplina.',
            ),
          })
        }

        throw error
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
      }
    },
    [
      ensureOperationAvailable,
      requestPut,
      listPath,
      verifyListRefresh,
      concursoId,
    ],
  )

  const deleteDiscipline = useCallback(
    async (discipline: ConcursoDisciplina): Promise<void> => {
      // A verificação específica vem antes do bloqueio genérico:
      // quando há uma exclusão incerta desta disciplina, a mensagem
      // diz exatamente o que falta fazer, em vez da mensagem genérica
      // de "reconcilie a operação anterior".
      if (isDeleteUncertain(concursoId, discipline.id)) {
        throw new Error(
          'Esta disciplina possui uma exclusão não reconciliada. Reconcilie antes de tentar excluir novamente.',
        )
      }

      ensureOperationAvailable()

      if (!Number.isInteger(discipline.id) || discipline.id <= 0) {
        throw new Error('Informe um identificador válido para a disciplina.')
      }

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'delete' })

      pendingMutationRef.current = {
        mode: 'delete',
        concursoId,
        id: discipline.id,
        nome: discipline.nome,
        ordem: discipline.ordem,
      }

      try {
        await requestDelete(`${listPath}/${discipline.id}`)

        pendingMutationRef.current = null
        clearDeleteUncertain(concursoId, discipline.id)

        try {
          await verifyListRefresh()
        } catch {
          const message =
            'A disciplina foi excluída, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.'

          setState({ status: 'sync-failed', mode: 'delete', message })

          throw new MutationSyncError(message)
        }

        setState({
          status: 'deleted',
          disciplineId: discipline.id,
          disciplineName: discipline.nome,
          message:
            'Disciplina excluída. Os tópicos e subtópicos associados também foram removidos.',
        })
      } catch (error: unknown) {
        if (error instanceof MutationSyncError) throw error

        if (isUncertainFailure(error)) {
          // Registra a exclusão incerta em sessionStorage para
          // recuperação nesta aba; não há caminho de abandono.
          registerDeleteUncertain({
            concursoId,
            disciplineId: discipline.id,
            disciplineName: discipline.nome,
            ordem: discipline.ordem,
          })

          setState({
            status: 'uncertain',
            mode: 'delete',
            message:
              'Não foi possível confirmar o resultado da exclusão. Consulte a disciplina antes de decidir o próximo passo.',
            disciplineId: discipline.id,
            disciplineName: discipline.nome,
          })
        } else if (isHttpError(error) && error.status === 404) {
          // A disciplina já não existe no servidor: a exclusão está
          // aplicada, mesmo sem o DELETE ter confirmado. Trata como
          // exclusão reconciliada (padrão das sessões), para o painel
          // atualizar a lista em vez de deixar uma disciplina
          // fantasma sem resposta. Não relança o erro: o painel
          // segue o caminho de sucesso e atualiza a lista.
          pendingMutationRef.current = null
          clearDeleteUncertain(concursoId, discipline.id)
          setState({
            status: 'deleted',
            disciplineId: discipline.id,
            disciplineName: discipline.nome,
            message:
              'A disciplina não foi encontrada: ela já havia sido excluída.',
          })

          return
        } else {
          pendingMutationRef.current = null
          setState({
            status: 'error',
            mode: 'delete',
            message: getErrorMessage(
              error,
              'Não foi possível excluir a disciplina.',
            ),
          })
        }

        throw error
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
      }
    },
    [
      ensureOperationAvailable,
      isDeleteUncertain,
      registerDeleteUncertain,
      clearDeleteUncertain,
      requestDelete,
      listPath,
      verifyListRefresh,
      concursoId,
    ],
  )

  const reconcile = useCallback(async (): Promise<ConcursoDisciplina | null> => {
    if (submissionInProgressRef.current) {
      throw new Error(
        'Aguarde a operação de disciplina em andamento antes de reconciliar.',
      )
    }

    // Restauração preguiçosa: a reconciliação pode ser acionada a
    // partir do estado incerto exibido (derivado do registro
    // persistido) antes de qualquer tentativa de mutação; nesse caso
    // a operação pendente ainda não foi preenchida.
    // Uma operação pendente de outro concurso é descartada antes:
    // ela não pode ser reconciliada no concurso atual.
    if (
      pendingMutationRef.current !== null &&
      pendingMutationRef.current.concursoId !== concursoId
    ) {
      pendingMutationRef.current = null
    }

    if (pendingMutationRef.current === null) {
      const restored = toRestoredUncertainDelete(
        uncertainDeletions.find(
          (deletion) => deletion.concursoId === concursoId,
        ),
      )

      if (restored) {
        pendingMutationRef.current = restored.pending
      }
    }

    const pending = pendingMutationRef.current

    if (!pending) {
      throw new Error('Não existe uma operação pendente de reconciliação.')
    }

    if (reconciliationInProgressRef.current) {
      throw new Error('Já existe uma reconciliação em andamento.')
    }

    reconciliationInProgressRef.current = true
    setIsReconciling(true)

    try {
      if (pending.mode === 'create') {
        const disciplinas =
          await requestGet<ConcursoDisciplina[]>(listPath)

        if (!Array.isArray(disciplinas)) {
          throw new Error('A API retornou uma lista inválida de disciplinas.')
        }

        const candidates = disciplinas.filter(
          (discipline) =>
            !pending.baselineIds.has(discipline.id) &&
            matchesRequest(discipline, pending.request),
        )

        if (candidates.length === 1) {
          const discipline = candidates[0]

          setState({
            status: 'uncertain',
            mode: 'create',
            possibleMatch: discipline,
            message:
              'Foi encontrado um registro compatível. Não é possível confirmar que ele foi criado por esta requisição. Você pode optar por utilizar o registro existente.',
          })

          return null
        }

        setState({
          status: 'uncertain',
          mode: 'create',
          message:
            candidates.length === 0
              ? 'A lista ainda não confirmou o cadastro. A ausência do registro não comprova que a operação falhou.'
              : 'Foram encontrados vários cadastros novos com os mesmos dados. Não é possível identificar com segurança qual corresponde à operação.',
        })

        return null
      }

      if (pending.mode === 'edit') {
        const discipline = await requestGet<ConcursoDisciplina>(
          `${listPath}/${pending.id}`,
        )

        if (discipline.id !== pending.id) {
          throw new Error(
            'A API retornou uma disciplina diferente da solicitada.',
          )
        }

        if (matchesRequest(discipline, pending.request)) {
          pendingMutationRef.current = null
          setState({
            status: 'success',
            mode: 'edit',
            discipline,
          })

          return discipline
        }

        setState({
          status: 'uncertain',
          mode: 'edit',
          message:
            'A disciplina existe, mas os dados atuais diferem dos enviados. Não repita a edição automaticamente.',
        })

        return null
      }

      // pending.mode === 'delete': a consulta individual decide.
      // 404 significa que a disciplina não existe mais: exclusão
      // reconciliada. 200 significa que ela ainda existe: a exclusão
      // permanece incerta e o DELETE não é reenviado.
      const discipline = await requestGet<ConcursoDisciplina>(
        `${listPath}/${pending.id}`,
      )

      if (discipline.id !== pending.id) {
        throw new Error(
          'A API retornou uma disciplina diferente da solicitada.',
        )
      }

      setState({
        status: 'uncertain',
        mode: 'delete',
        message:
          'A disciplina ainda existe. A exclusão não foi confirmada. Não repita a exclusão automaticamente.',
        disciplineId: pending.id,
        disciplineName: pending.nome,
      })

      return null
    } catch (error: unknown) {
      if (
        pending.mode === 'edit' &&
        isHttpError(error) &&
        error.status === 404
      ) {
        // A disciplina foi excluída no servidor entre o PUT incerto
        // e a reconciliação: é um fato terminal, não uma incerteza.
        // Resolve para 'not-found' (padrão do referência) e libera
        // novas operações, sem relançar.
        pendingMutationRef.current = null
        setState({
          status: 'not-found',
          message: 'A disciplina não foi encontrada durante a reconciliação.',
        })

        return null
      }

      if (
        pending.mode === 'delete' &&
        isHttpError(error) &&
        error.status === 404
      ) {
        pendingMutationRef.current = null
        clearDeleteUncertain(concursoId, pending.id)

        const deletedDiscipline: ConcursoDisciplina = {
          id: pending.id,
          concursoId,
          nome: pending.nome,
          ordem: pending.ordem,
        }

        setState({
          status: 'deleted',
          disciplineId: pending.id,
          disciplineName: pending.nome,
          message: 'A exclusão foi confirmada: a disciplina não existe mais.',
        })

        return deletedDiscipline
      }

      setState((previous) => ({
        status: 'uncertain',
        mode: pending.mode,
        message:
          previous.status === 'uncertain'
            ? previous.message
            : 'A operação ainda não foi confirmada.',
        reconciliationError: getErrorMessage(
          error,
          'Não foi possível consultar as disciplinas para reconciliar a operação.',
        ),
        ...(pending.mode === 'delete'
          ? {
              disciplineId: pending.id,
              disciplineName: pending.nome,
            }
          : {}),
        ...(previous.status === 'uncertain' && previous.possibleMatch
          ? { possibleMatch: previous.possibleMatch }
          : {}),
      }))

      throw error
    } finally {
      reconciliationInProgressRef.current = false
      setIsReconciling(false)
    }
  }, [requestGet, listPath, clearDeleteUncertain, concursoId, uncertainDeletions])

  const acceptPossibleMatch = useCallback((): ConcursoDisciplina | null => {
    const pending = pendingMutationRef.current

    if (
      pending?.mode !== 'create' ||
      submissionInProgressRef.current ||
      reconciliationInProgressRef.current ||
      state.status !== 'uncertain' ||
      !state.possibleMatch
    ) {
      return null
    }

    const discipline = state.possibleMatch
    pendingMutationRef.current = null

    setState({
      status: 'reconciled',
      discipline,
      message:
        'Você optou por utilizar o registro existente. Não foi possível determinar se ele foi criado pela requisição original.',
    })

    return discipline
  }, [state])

  const reset = useCallback(() => {
    if (
      submissionInProgressRef.current ||
      reconciliationInProgressRef.current
    ) {
      return
    }

    // Uma operação pendente de outro concurso não impede o reset
    // do concurso atual.
    if (
      pendingMutationRef.current !== null &&
      pendingMutationRef.current.concursoId !== concursoId
    ) {
      pendingMutationRef.current = null
    }

    if (pendingMutationRef.current !== null) {
      return
    }

    setState({ status: 'idle' })
  }, [concursoId])

  return {
    state: displayState,
    isSubmitting,
    isReconciling,
    createDiscipline,
    updateDiscipline,
    deleteDiscipline,
    reconcile,
    acceptPossibleMatch,
    reset,
  }
}
