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
  // Somente cadastro e edição incertos vivem neste estado global.
  // Uma exclusão incerta é acompanhada pela coleção persistida
  // (uncertainDeletions), para não bloquear um novo cadastro nem ser
  // sobrescrita por ele.
  | {
      status: 'uncertain'
      mode: 'create' | 'edit'
      message: string
      reconciliationError?: string
      possibleMatch?: ConcursoDisciplina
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

// Operações pendentes em memória: somente cadastro e edição, que não
// possuem restauração persistente. Exclusões incertas vivem na
// coleção persistida em sessionStorage e nunca ocupam esta
// referência, para um cadastro posterior não sobrescrevê-las.
type PendingMutation = PendingCreate | PendingEdit

interface UseContestDisciplineMutationsReturn {
  state: DisciplineMutationState
  isSubmitting: boolean
  isReconciling: boolean
  // Exclusões incertas persistidas do concurso atual (coleção, pois
  // pode haver mais de um registro). O aviso de cada uma é
  // renderizado a partir daqui, independentemente do estado global.
  uncertainDeletions: UncertainDisciplineDeletion[]
  // Mensagem da última consulta de reconciliação de cada exclusão
  // incerta do concurso atual, por disciplineId. Fica em memória:
  // o contrato persistido não guarda mensagens de erro.
  deleteReconciliationMessages: Record<number, string>
  // disciplineId da exclusão cuja consulta está em andamento, ou
  // null. Permite mostrar "Consultando..." somente naquele aviso.
  reconcilingDeleteId: number | null
  createDiscipline: (
    request: ConcursoDisciplinaRequest,
  ) => Promise<ConcursoDisciplina>
  updateDiscipline: (
    id: number,
    request: ConcursoDisciplinaRequest,
  ) => Promise<ConcursoDisciplina>
  deleteDiscipline: (discipline: ConcursoDisciplina) => Promise<void>
  reconcile: () => Promise<ConcursoDisciplina | null>
  // Reconcilia uma exclusão incerta específica pela consulta
  // individual. Resolve true quando a exclusão foi confirmada
  // (GET 404) e o registro foi removido; resolve false quando a
  // disciplina ainda existe ou a consulta falhou (a mensagem fica
  // em deleteReconciliationMessages). Nunca reenvia o DELETE e
  // nunca sobrescreve o estado global de cadastro/edição.
  reconcileDelete: (disciplineId: number) => Promise<boolean>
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

  // Exclusões incertas persistidas deste concurso. São a fonte do
  // aviso e do bloqueio de edição/exclusão; um novo cadastro não é
  // bloqueado por elas nem as sobrescreve. Registros de outros
  // concursos não aparecem aqui e não bloqueiam este concurso.
  const uncertainDeletionsForContest = uncertainDeletions.filter(
    (deletion) => deletion.concursoId === concursoId,
  )

  const [state, setState] = useState<DisciplineMutationState>({
    status: 'idle',
  })
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isReconciling, setIsReconciling] = useState(false)
  // Mensagens de reconciliação de exclusão em memória, com chave
  // composta concursoId:disciplineId para não colidir ao trocar de
  // concurso; a exposição ao painel filtra o concurso atual.
  const [deleteMessagesByKey, setDeleteMessagesByKey] = useState<
    Record<string, string>
  >({})
  const [reconcilingDelete, setReconcilingDelete] = useState<{
    concursoId: number
    disciplineId: number
  } | null>(null)

  const submissionInProgressRef = useRef(false)
  const reconciliationInProgressRef = useRef(false)
  const pendingMutationRef = useRef<PendingMutation | null>(null)

  const deleteReconciliationMessages: Record<number, string> = {}

  for (const deletion of uncertainDeletionsForContest) {
    const message =
      deleteMessagesByKey[`${concursoId}:${deletion.disciplineId}`]

    if (message) {
      deleteReconciliationMessages[deletion.disciplineId] = message
    }
  }

  const reconcilingDeleteId =
    reconcilingDelete?.concursoId === concursoId
      ? reconcilingDelete.disciplineId
      : null

  // O estado interno pertence ao concurso exibido: ao trocar de
  // concurso sem remontar o painel, ele é ajustado durante a
  // renderização (padrão recomendado do React para ajustar estado
  // quando uma prop muda) para ocioso. As exclusões incertas do
  // novo concurso aparecem pela coleção filtrada, sem passar pelo
  // estado global. Nenhuma ref é lida ou escrita aqui: a operação
  // pendente de outro concurso é descartada preguiçosamente em
  // ensureOperationAvailable, reconcile e reset. Uma operação em
  // andamento não é interrompida pela troca: o ajuste é adiado até
  // ela terminar, e o resultado dela ainda é aplicado ao final.
  const [previousConcursoId, setPreviousConcursoId] = useState(concursoId)

  if (previousConcursoId !== concursoId) {
    setPreviousConcursoId(concursoId)

    if (!isSubmitting && !isReconciling) {
      setState({ status: 'idle' })
    }
  }

  // Disponibilidade por tipo de operação: um cadastro independente
  // não é bloqueado por uma exclusão incerta persistida, mas edição
  // e exclusão continuam bloqueadas enquanto houver qualquer
  // registro deste concurso. Todos respeitam submissão/reconciliação
  // em andamento e cadastro/edição pendente incerto. A validação
  // fica no hook, não somente nos botões da interface.
  const ensureOperationAvailable = useCallback(
    (mode: DisciplineMutationMode) => {
      if (submissionInProgressRef.current) {
        throw new Error('Já existe uma operação de disciplina em andamento.')
      }

      if (reconciliationInProgressRef.current) {
        throw new Error('Aguarde a reconciliação em andamento.')
      }

      // Uma operação pendente de outro concurso não bloqueia o
      // concurso atual: ela é descartada aqui.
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

      if (
        mode !== 'create' &&
        uncertainDeletions.some(
          (deletion) => deletion.concursoId === concursoId,
        )
      ) {
        throw new Error(
          'Existe uma exclusão incerta neste concurso. Reconcilie a exclusão antes de editar ou excluir outra disciplina.',
        )
      }
    },
    [uncertainDeletions, concursoId],
  )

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
      ensureOperationAvailable('create')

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
      setIsSubmitting,
      setState,
    ],
  )

  const updateDiscipline = useCallback(
    async (
      id: number,
      request: ConcursoDisciplinaRequest,
    ): Promise<ConcursoDisciplina> => {
      ensureOperationAvailable('edit')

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
      setIsSubmitting,
      setState,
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

      ensureOperationAvailable('delete')

      if (!Number.isInteger(discipline.id) || discipline.id <= 0) {
        throw new Error('Informe um identificador válido para a disciplina.')
      }

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setState({ status: 'submitting', mode: 'delete' })

      try {
        await requestDelete(`${listPath}/${discipline.id}`)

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
          // recuperação nesta aba; não há caminho de abandono. O
          // estado global volta a ocioso: o acompanhamento passa a
          // ser somente a coleção persistida, para um novo cadastro
          // não ser bloqueado nem sobrescrever o registro.
          registerDeleteUncertain({
            concursoId,
            disciplineId: discipline.id,
            disciplineName: discipline.nome,
            ordem: discipline.ordem,
          })

          setState({ status: 'idle' })
        } else if (isHttpError(error) && error.status === 404) {
          // A disciplina já não existe no servidor: a exclusão está
          // aplicada, mesmo sem o DELETE ter confirmado. Trata como
          // exclusão reconciliada (padrão das sessões), para o painel
          // atualizar a lista em vez de deixar uma disciplina
          // fantasma sem resposta. Não relança o erro: o painel
          // segue o caminho de sucesso e atualiza a lista.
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
      setIsSubmitting,
      setState,
    ],
  )

  const reconcile = useCallback(async (): Promise<ConcursoDisciplina | null> => {
    if (submissionInProgressRef.current) {
      throw new Error(
        'Aguarde a operação de disciplina em andamento antes de reconciliar.',
      )
    }

    // Reconcilia somente cadastro/edição pendentes em memória. Uma
    // exclusão incerta persistida nunca é selecionada aqui: ela tem
    // fluxo próprio em reconcileDelete, para as duas pendências
    // coexistirem sem uma apagar a outra.
    // Uma operação pendente de outro concurso é descartada antes:
    // ela não pode ser reconciliada no concurso atual.
    if (
      pendingMutationRef.current !== null &&
      pendingMutationRef.current.concursoId !== concursoId
    ) {
      pendingMutationRef.current = null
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
        ...(previous.status === 'uncertain' && previous.possibleMatch
          ? { possibleMatch: previous.possibleMatch }
          : {}),
      }))

      throw error
    } finally {
      reconciliationInProgressRef.current = false
      setIsReconciling(false)
    }

    // Inalcançável: cadastro e edição sempre retornam ou lançam
    // acima. O retorno explícito satisfaz o tipo de retorno sem
    // depender do estreitamento de pending.mode pelo compilador.
    return null
  }, [requestGet, listPath, concursoId, setIsReconciling, setState])

  // Reconciliação específica de uma exclusão incerta persistida,
  // pelo identificador da disciplina. Executa sequencialmente com
  // as demais operações (mesmas refs de concorrência) e nunca
  // sobrescreve o estado global: um cadastro incerto pendente, com
  // seu possibleMatch, sobrevive a esta consulta.
  const reconcileDelete = useCallback(
    async (disciplineId: number): Promise<boolean> => {
      if (submissionInProgressRef.current) {
        throw new Error(
          'Aguarde a operação de disciplina em andamento antes de reconciliar.',
        )
      }

      if (reconciliationInProgressRef.current) {
        throw new Error('Já existe uma reconciliação em andamento.')
      }

      const record = uncertainDeletions.find(
        (deletion) =>
          deletion.concursoId === concursoId &&
          deletion.disciplineId === disciplineId,
      )

      if (!record) {
        throw new Error(
          'Não existe uma exclusão incerta desta disciplina para reconciliar.',
        )
      }

      const messageKey = `${concursoId}:${disciplineId}`

      reconciliationInProgressRef.current = true
      setIsReconciling(true)
      setReconcilingDelete({ concursoId, disciplineId })

      try {
        // 200: a disciplina ainda existe; a exclusão permanece
        // incerta e o DELETE não é reenviado.
        const discipline = await requestGet<ConcursoDisciplina>(
          `${listPath}/${disciplineId}`,
        )

        if (discipline.id !== disciplineId) {
          throw new Error(
            'A API retornou uma disciplina diferente da solicitada.',
          )
        }

        setDeleteMessagesByKey((previous) => ({
          ...previous,
          [messageKey]:
            'A disciplina ainda existe. A exclusão não foi confirmada. Não repita a exclusão automaticamente.',
        }))

        return false
      } catch (error: unknown) {
        // 404: a disciplina não existe mais; a exclusão está
        // confirmada. Remove somente este registro e a mensagem
        // dele, sem tocar no estado global nem repetir o DELETE.
        if (isHttpError(error) && error.status === 404) {
          clearDeleteUncertain(concursoId, disciplineId)
          setDeleteMessagesByKey((previous) => {
            const next = { ...previous }
            delete next[messageKey]
            return next
          })

          return true
        }

        // Falha de consulta: o registro permanece e o erro fica
        // disponível para exibição no aviso da exclusão. Não
        // relança: a mensagem já está no mapa e uma nova consulta
        // pode ser feita depois.
        setDeleteMessagesByKey((previous) => ({
          ...previous,
          [messageKey]: getErrorMessage(
            error,
            'Não foi possível consultar a disciplina para reconciliar a exclusão.',
          ),
        }))

        return false
      } finally {
        reconciliationInProgressRef.current = false
        setIsReconciling(false)
        setReconcilingDelete(null)
      }
    },
    [
      uncertainDeletions,
      concursoId,
      requestGet,
      listPath,
      clearDeleteUncertain,
      setIsReconciling,
      setReconcilingDelete,
      setDeleteMessagesByKey,
    ],
  )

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
  }, [state, setState])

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

    // Cadastro/edição pendente incerto não pode ser descartado.
    // Com somente exclusões incertas persistidas, o reset limpa o
    // estado transitório sem remover registros nem mensagens de
    // reconciliação de exclusão, e sem liberar edição/exclusão
    // (o bloqueio vem da coleção persistida).
    if (pendingMutationRef.current !== null) {
      return
    }

    setState({ status: 'idle' })
  }, [concursoId, setState])

  return {
    state,
    isSubmitting,
    isReconciling,
    uncertainDeletions: uncertainDeletionsForContest,
    deleteReconciliationMessages,
    reconcilingDeleteId,
    createDiscipline,
    updateDiscipline,
    deleteDiscipline,
    reconcile,
    reconcileDelete,
    acceptPossibleMatch,
    reset,
  }
}
