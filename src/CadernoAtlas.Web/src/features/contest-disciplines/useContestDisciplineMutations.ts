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

// Resultado tipado da consulta de reconciliação de uma exclusão
// incerta. 'exists' traz os dados atuais retornados pela API: a
// disciplina existe no momento da consulta, o que não garante que
// uma requisição DELETE anterior não conclua depois — por isso a
// resolução é sempre decisão explícita do usuário.
export type DeleteReconciliationResult =
  | { status: 'deleted' }
  | { status: 'exists'; discipline: ConcursoDisciplina }
  | { status: 'unavailable'; message: string }

// Resultado guardado em memória por exclusão incerta: o que a
// última consulta encontrou. 'exists' pode carregar a mensagem de
// uma nova tentativa de exclusão recusada por erro HTTP definido,
// sem perder a informação de que a disciplina foi encontrada.
export type DeleteReconciliationState =
  | {
      status: 'exists'
      discipline: ConcursoDisciplina
      message?: string
    }
  | { status: 'unavailable'; message: string }

// Resultado da decisão explícita de manter a disciplina.
export type KeepDisciplineResult =
  | { status: 'kept'; discipline: ConcursoDisciplina }
  | { status: 'deleted' }
  | { status: 'unavailable'; message: string }

// Resultado da nova tentativa explícita de exclusão.
export type RetryDeleteResult =
  | { status: 'deleted' }
  | { status: 'unavailable'; message: string }

export type DeleteResolutionAction = 'reconcile' | 'keep' | 'retry'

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
  // Resultado da última consulta de cada exclusão incerta do
  // concurso atual, por disciplineId. Fica em memória: o contrato
  // persistido não guarda resultados nem mensagens, e recarregar a
  // página exige consultar novamente antes de resolver.
  deleteReconciliationResults: Record<number, DeleteReconciliationState>
  // Exclusão cuja resolução está em andamento (consulta, manter ou
  // nova tentativa), ou null. Permite mostrar o indicador somente
  // naquele aviso, sem ambiguidade entre registros.
  deleteResolutionInProgress: {
    disciplineId: number
    action: DeleteResolutionAction
  } | null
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
  // individual: 'deleted' quando o GET retorna 404 e o registro é
  // removido; 'exists' com os dados atuais quando retorna 200;
  // 'unavailable' quando a consulta falha. Nunca reenvia o DELETE
  // e nunca sobrescreve o estado global de cadastro/edição.
  reconcileDelete: (
    disciplineId: number,
  ) => Promise<DeleteReconciliationResult>
  // Decisão explícita de manter a disciplina: exige registro
  // pendente e resultado 'exists' atual, consulta novamente e só
  // então remove a pendência (200), resolve como excluída (404) ou
  // preserva o registro exigindo nova consulta (falha).
  keepDisciplineAfterUncertainDelete: (
    disciplineId: number,
  ) => Promise<KeepDisciplineResult>
  // Nova tentativa explícita de exclusão: exige registro pendente e
  // resultado 'exists' atual e envia um único DELETE por chamada,
  // sem limpar o registro antes. Confirmação (204/404) remove a
  // pendência; resultado incerto ou erro HTTP a preserva.
  retryDeleteAfterUncertain: (
    disciplineId: number,
  ) => Promise<RetryDeleteResult>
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
  // Resultados de consulta de exclusão em memória, com chave
  // composta concursoId:disciplineId para não colidir ao trocar de
  // concurso; a exposição ao painel filtra o concurso atual.
  const [deleteResultsByKey, setDeleteResultsByKey] = useState<
    Record<string, DeleteReconciliationState>
  >({})
  const [deleteResolution, setDeleteResolution] = useState<{
    concursoId: number
    disciplineId: number
    action: DeleteResolutionAction
  } | null>(null)

  const submissionInProgressRef = useRef(false)
  const reconciliationInProgressRef = useRef(false)
  const pendingMutationRef = useRef<PendingMutation | null>(null)

  const deleteReconciliationResults: Record<
    number,
    DeleteReconciliationState
  > = {}

  for (const deletion of uncertainDeletionsForContest) {
    const result =
      deleteResultsByKey[`${concursoId}:${deletion.disciplineId}`]

    if (result) {
      deleteReconciliationResults[deletion.disciplineId] = result
    }
  }

  const deleteResolutionInProgress =
    deleteResolution?.concursoId === concursoId
      ? {
          disciplineId: deleteResolution.disciplineId,
          action: deleteResolution.action,
        }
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

  // Disponibilidade global: submissão/reconciliação em andamento e
  // cadastro/edição pendente incerto bloqueiam qualquer operação.
  // Uma exclusão incerta persistida NÃO bloqueia globalmente: ela
  // protege somente a própria disciplina, validada por
  // identificador em updateDiscipline e deleteDiscipline. A
  // validação fica no hook, não somente nos botões da interface.
  const ensureOperationAvailable = useCallback(() => {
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
    },
    [concursoId],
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
      setIsSubmitting,
      setState,
    ],
  )

  const updateDiscipline = useCallback(
    async (
      id: number,
      request: ConcursoDisciplinaRequest,
    ): Promise<ConcursoDisciplina> => {
      // Bloqueio individual: somente a disciplina com exclusão
      // incerta fica protegida; as demais podem ser editadas.
      if (isDeleteUncertain(concursoId, id)) {
        throw new Error(
          'Esta disciplina possui uma exclusão não reconciliada. Consulte a exclusão e decida como resolver antes de editar.',
        )
      }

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
      isDeleteUncertain,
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

      ensureOperationAvailable()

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

  // Helpers da resolução de exclusões incertas. O resultado da
  // consulta vive em memória por chave composta; remover a
  // pendência sempre remove também o resultado associado, e nunca
  // toca registros de outras disciplinas.
  const setDeleteResult = useCallback(
    (
      disciplineId: number,
      result: DeleteReconciliationState | null,
    ): void => {
      const key = `${concursoId}:${disciplineId}`

      setDeleteResultsByKey((previous) => {
        if (result === null) {
          if (!(key in previous)) return previous

          const next = { ...previous }
          delete next[key]
          return next
        }

        return { ...previous, [key]: result }
      })
    },
    [concursoId, setDeleteResultsByKey],
  )

  const clearUncertainDelete = useCallback(
    (disciplineId: number): void => {
      clearDeleteUncertain(concursoId, disciplineId)
      setDeleteResult(disciplineId, null)
    },
    [clearDeleteUncertain, concursoId, setDeleteResult],
  )

  // Pré-condições compartilhadas da resolução manual (manter ou
  // excluir novamente): registro pendente, resultado 'exists'
  // atual da consulta e nenhuma operação incompatível em
  // andamento ou pendente. Sem 'exists' atual não há decisão:
  // uma mensagem antiga não autoriza resolver.
  const ensureDeleteResolutionAvailable = useCallback(
    (disciplineId: number): UncertainDisciplineDeletion => {
      if (submissionInProgressRef.current) {
        throw new Error(
          'Aguarde a operação de disciplina em andamento antes de resolver a exclusão.',
        )
      }

      if (reconciliationInProgressRef.current) {
        throw new Error('Já existe uma reconciliação em andamento.')
      }

      if (
        pendingMutationRef.current !== null &&
        pendingMutationRef.current.concursoId !== concursoId
      ) {
        pendingMutationRef.current = null
      }

      if (pendingMutationRef.current !== null) {
        throw new Error(
          'Reconcilie a operação anterior antes de resolver a exclusão.',
        )
      }

      // Com sync-failed/not-found global ativo, resolver não pode
      // sobrescrever esse estado (o retry gravaria 'deleted' e
      // reabilitaria um formulário já confirmado, com risco de
      // duplicidade). A lista precisa ser atualizada antes; a
      // consulta (reconcileDelete) continua liberada.
      if (
        state.status === 'sync-failed' ||
        state.status === 'not-found'
      ) {
        throw new Error(
          'Atualize a lista antes de resolver a exclusão incerta.',
        )
      }

      const record = uncertainDeletions.find(
        (deletion) =>
          deletion.concursoId === concursoId &&
          deletion.disciplineId === disciplineId,
      )

      if (!record) {
        throw new Error(
          'Não existe uma exclusão incerta desta disciplina para resolver.',
        )
      }

      const result =
        deleteResultsByKey[`${concursoId}:${disciplineId}`]

      if (result?.status !== 'exists') {
        throw new Error(
          'Consulte a disciplina antes de decidir como resolver a exclusão incerta.',
        )
      }

      return record
    },
    [concursoId, uncertainDeletions, deleteResultsByKey, state],
  )

  // Reconciliação específica de uma exclusão incerta persistida,
  // pelo identificador da disciplina. Executa sequencialmente com
  // as demais operações (mesmas refs de concorrência) e nunca
  // sobrescreve o estado global: um cadastro incerto pendente, com
  // seu possibleMatch, sobrevive a esta consulta.
  const reconcileDelete = useCallback(
    async (
      disciplineId: number,
    ): Promise<DeleteReconciliationResult> => {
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

      reconciliationInProgressRef.current = true
      setIsReconciling(true)
      setDeleteResolution({
        concursoId,
        disciplineId,
        action: 'reconcile',
      })

      try {
        const discipline = await requestGet<ConcursoDisciplina>(
          `${listPath}/${disciplineId}`,
        )

        if (discipline.id !== disciplineId) {
          throw new Error(
            'A API retornou uma disciplina diferente da solicitada.',
          )
        }

        // 200: existe no momento da consulta. O registro permanece
        // e as opções de resolução manual são apresentadas; o
        // DELETE não é reenviado automaticamente.
        setDeleteResult(disciplineId, {
          status: 'exists',
          discipline,
        })

        return { status: 'exists', discipline }
      } catch (error: unknown) {
        // 404: a disciplina não existe mais; a exclusão está
        // confirmada. Remove somente este registro e o resultado
        // dele, sem tocar no estado global nem repetir o DELETE.
        if (isHttpError(error) && error.status === 404) {
          clearUncertainDelete(disciplineId)

          return { status: 'deleted' }
        }

        const message = getErrorMessage(
          error,
          'Não foi possível consultar a disciplina para reconciliar a exclusão.',
        )

        setDeleteResult(disciplineId, {
          status: 'unavailable',
          message,
        })

        return { status: 'unavailable', message }
      } finally {
        reconciliationInProgressRef.current = false
        setIsReconciling(false)
        setDeleteResolution(null)
      }
    },
    [
      uncertainDeletions,
      concursoId,
      requestGet,
      listPath,
      clearUncertainDelete,
      setDeleteResult,
      setIsReconciling,
      setDeleteResolution,
    ],
  )

  // Decisão explícita de manter a disciplina. Consulta novamente
  // antes de remover a pendência: a existência precisa ser
  // reconfirmada no momento da decisão, não só na consulta
  // anterior. Não sobrescreve o estado global de cadastro/edição.
  const keepDisciplineAfterUncertainDelete = useCallback(
    async (disciplineId: number): Promise<KeepDisciplineResult> => {
      ensureDeleteResolutionAvailable(disciplineId)

      reconciliationInProgressRef.current = true
      setIsReconciling(true)
      setDeleteResolution({
        concursoId,
        disciplineId,
        action: 'keep',
      })

      try {
        const discipline = await requestGet<ConcursoDisciplina>(
          `${listPath}/${disciplineId}`,
        )

        if (discipline.id !== disciplineId) {
          throw new Error(
            'A API retornou uma disciplina diferente da solicitada.',
          )
        }

        clearUncertainDelete(disciplineId)

        return { status: 'kept', discipline }
      } catch (error: unknown) {
        if (isHttpError(error) && error.status === 404) {
          clearUncertainDelete(disciplineId)

          return { status: 'deleted' }
        }

        // Falha na reconfirmação: o registro permanece e o
        // 'exists' anterior é descartado — resolver exige consultar
        // novamente, para a decisão não se apoiar em dado velho.
        const message = getErrorMessage(
          error,
          'Não foi possível reconfirmar a disciplina para mantê-la. Consulte novamente antes de decidir.',
        )

        setDeleteResult(disciplineId, {
          status: 'unavailable',
          message,
        })

        return { status: 'unavailable', message }
      } finally {
        reconciliationInProgressRef.current = false
        setIsReconciling(false)
        setDeleteResolution(null)
      }
    },
    [
      ensureDeleteResolutionAvailable,
      concursoId,
      requestGet,
      listPath,
      clearUncertainDelete,
      setDeleteResult,
      setIsReconciling,
      setDeleteResolution,
    ],
  )

  // Nova tentativa explícita de exclusão. Como o manter,
  // reconfirma a existência com uma consulta individual antes de
  // enviar: um 'exists' antigo não autoriza excluir com base em
  // dado velho. Um único DELETE por chamada e sem limpar o
  // registro antes de enviar: se o resultado voltar a ser
  // incerto, a pendência continua salva.
  const retryDeleteAfterUncertain = useCallback(
    async (disciplineId: number): Promise<RetryDeleteResult> => {
      const record = ensureDeleteResolutionAvailable(disciplineId)

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setDeleteResolution({
        concursoId,
        disciplineId,
        action: 'retry',
      })

      // Exclusão confirmada (DELETE aceito ou disciplina já
      // ausente): remove a pendência e confere a atualização da
      // lista, como no fluxo normal de exclusão.
      const confirmDeleted = async (
        message: string,
      ): Promise<RetryDeleteResult> => {
        clearUncertainDelete(disciplineId)

        try {
          await verifyListRefresh()
        } catch {
          const syncMessage =
            'A disciplina foi excluída, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.'

          setState({
            status: 'sync-failed',
            mode: 'delete',
            message: syncMessage,
          })

          throw new MutationSyncError(syncMessage)
        }

        setState({
          status: 'deleted',
          disciplineId,
          disciplineName: record.disciplineName,
          message,
        })

        return { status: 'deleted' }
      }

      try {
        // Reconfirmação: 200 atualiza o 'exists' com os dados
        // frescos e só então o DELETE é enviado; 404 resolve como
        // excluída sem enviar DELETE; falha preserva o registro e
        // descarta o 'exists', exigindo nova consulta.
        let freshDiscipline: ConcursoDisciplina

        try {
          freshDiscipline = await requestGet<ConcursoDisciplina>(
            `${listPath}/${disciplineId}`,
          )

          if (freshDiscipline.id !== disciplineId) {
            throw new Error(
              'A API retornou uma disciplina diferente da solicitada.',
            )
          }
        } catch (error: unknown) {
          if (isHttpError(error) && error.status === 404) {
            return await confirmDeleted(
              'A disciplina não foi encontrada: ela já havia sido excluída.',
            )
          }

          const message = getErrorMessage(
            error,
            'Não foi possível reconfirmar a disciplina para excluí-la novamente. Consulte novamente antes de decidir.',
          )

          setDeleteResult(disciplineId, {
            status: 'unavailable',
            message,
          })

          return { status: 'unavailable', message }
        }

        setDeleteResult(disciplineId, {
          status: 'exists',
          discipline: freshDiscipline,
        })

        try {
          await requestDelete(`${listPath}/${disciplineId}`)
        } catch (error: unknown) {
          if (isHttpError(error) && error.status === 404) {
            // Já não existe: a exclusão está aplicada. Remove a
            // pendência como na confirmação, sem nova tentativa.
            return await confirmDeleted(
              'A disciplina não foi encontrada: ela já havia sido excluída.',
            )
          }

          if (isUncertainFailure(error)) {
            // Novo resultado incerto: registro preservado e
            // 'exists' descartado, exigindo nova consulta antes
            // de decidir de novo. Nenhuma tentativa automática é
            // iniciada.
            const message =
              'Não foi possível confirmar o resultado da nova tentativa de exclusão. Consulte a disciplina antes de decidir o próximo passo.'

            setDeleteResult(disciplineId, {
              status: 'unavailable',
              message,
            })

            return { status: 'unavailable', message }
          }

          // Erro HTTP definido (ex.: 400/403): a nova tentativa
          // foi recusada, mas isso não prova que a primeira não
          // foi aplicada. A pendência e o 'exists' (agora com os
          // dados frescos da reconfirmação) são preservados, com
          // a mensagem do erro, para o usuário decidir de novo.
          const message = getErrorMessage(
            error,
            'Não foi possível excluir a disciplina na nova tentativa.',
          )

          setDeleteResult(disciplineId, {
            status: 'exists',
            discipline: freshDiscipline,
            message,
          })

          return { status: 'unavailable', message }
        }

        return await confirmDeleted(
          'Disciplina excluída. Os tópicos e subtópicos associados também foram removidos.',
        )
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
        setDeleteResolution(null)
      }
    },
    [
      ensureDeleteResolutionAvailable,
      concursoId,
      requestGet,
      requestDelete,
      listPath,
      clearUncertainDelete,
      verifyListRefresh,
      setDeleteResult,
      setIsSubmitting,
      setDeleteResolution,
      setState,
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
    // estado transitório sem remover registros nem resultados de
    // consulta de exclusão; o bloqueio individual da disciplina
    // pendente vem da coleção persistida.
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
    deleteReconciliationResults,
    deleteResolutionInProgress,
    createDiscipline,
    updateDiscipline,
    deleteDiscipline,
    reconcile,
    reconcileDelete,
    keepDisciplineAfterUncertainDelete,
    retryDeleteAfterUncertain,
    acceptPossibleMatch,
    reset,
  }
}
