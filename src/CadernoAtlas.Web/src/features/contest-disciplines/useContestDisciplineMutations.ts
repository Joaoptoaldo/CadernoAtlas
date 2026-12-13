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
import {
  useContestDisciplineUncertainEdits,
  type UncertainDisciplineEdit,
} from './useContestDisciplineUncertainEdits'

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
  // Somente o cadastro incerto vive neste estado global. Edições e
  // exclusões incertas são acompanhadas pelas coleções persistidas
  // (uncertainEdits/uncertainDeletions), para não bloquear
  // operações independentes nem ser sobrescritas por elas.
  | {
      status: 'uncertain'
      mode: 'create'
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

// Resultado tipado da consulta de reconciliação de uma edição
// incerta: 'updated' quando os dados atuais já são os enviados,
// 'different' com os dados atuais quando diferem, 'missing' quando
// a disciplina não existe mais e 'unavailable' quando a consulta
// falha. Como na exclusão, o 200 comprova o estado no momento da
// consulta, sem garantir que o PUT anterior não conclua depois —
// por isso resolver é sempre decisão explícita do usuário.
export type EditReconciliationResult =
  | { status: 'updated'; discipline: ConcursoDisciplina }
  | { status: 'different'; discipline: ConcursoDisciplina }
  | { status: 'missing' }
  | { status: 'unavailable'; message: string }

// Resultado guardado em memória por edição incerta: somente o que
// autoriza decisão ('different') ou a mensagem da última falha.
export type EditReconciliationState =
  | { status: 'different'; discipline: ConcursoDisciplina }
  | { status: 'unavailable'; message: string }

// Resultado da decisão explícita de usar os dados atuais.
export type KeepCurrentDisciplineResult =
  | { status: 'kept'; discipline: ConcursoDisciplina }
  | { status: 'missing' }
  | { status: 'unavailable'; message: string }

// Resultado da reaplicação explícita das alterações.
export type RetryEditResult =
  | { status: 'updated'; discipline: ConcursoDisciplina }
  | { status: 'missing' }
  | { status: 'unavailable'; message: string }

export type EditResolutionAction = 'reconcile' | 'keep' | 'retry'

interface PendingCreate {
  mode: 'create'
  concursoId: number
  request: ConcursoDisciplinaRequest
  baselineIds: Set<number>
}

// Operação pendente em memória: somente o cadastro, que não possui
// restauração persistente. Edições e exclusões incertas vivem nas
// coleções persistidas em sessionStorage e nunca ocupam esta
// referência, para operações independentes não as sobrescreverem.
type PendingMutation = PendingCreate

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
  // Edições incertas persistidas do concurso atual, resultado da
  // última consulta de cada uma e resolução em andamento, no mesmo
  // padrão das exclusões incertas.
  uncertainEdits: UncertainDisciplineEdit[]
  // Indisponibilidade do armazenamento da aba em cada mecanismo:
  // com ela ativa, o acompanhamento existe só em memória nesta
  // montagem, sem garantia de recuperação após recarregar. Os
  // registros conhecidos continuam protegendo suas disciplinas.
  isDeletePersistenceUnavailable: boolean
  isEditPersistenceUnavailable: boolean
  editReconciliationResults: Record<number, EditReconciliationState>
  editResolutionInProgress: {
    disciplineId: number
    action: EditResolutionAction
  } | null
  createDiscipline: (
    request: ConcursoDisciplinaRequest,
  ) => Promise<ConcursoDisciplina>
  updateDiscipline: (
    id: number,
    request: ConcursoDisciplinaRequest,
    disciplineName?: string,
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
  // Reconcilia uma edição incerta específica pela consulta
  // individual, sem reenviar o PUT e sem sobrescrever o estado
  // global de cadastro.
  reconcileEdit: (
    disciplineId: number,
  ) => Promise<EditReconciliationResult>
  // Decisão explícita de usar os dados atuais: exige registro e
  // resultado 'different' atual, reconfirma com nova consulta e só
  // então remove a pendência, sem enviar PUT.
  keepCurrentDisciplineAfterUncertainEdit: (
    disciplineId: number,
  ) => Promise<KeepCurrentDisciplineResult>
  // Reaplicação explícita: exige registro e resultado 'different'
  // atual, reconfirma com nova consulta e envia no máximo um PUT
  // com os valores originalmente registrados, sem limpar o
  // registro antes.
  retryEditAfterUncertainOutcome: (
    disciplineId: number,
  ) => Promise<RetryEditResult>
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
    isPersistenceUnavailable: isDeletePersistenceUnavailable,
  } = useContestDisciplineUncertainDeletions()

  const {
    uncertainEdits,
    registerEditUncertain,
    clearEditUncertain,
    isEditUncertain,
    isPersistenceUnavailable: isEditPersistenceUnavailable,
  } = useContestDisciplineUncertainEdits()

  // Exclusões incertas persistidas deste concurso. São a fonte do
  // aviso e do bloqueio de edição/exclusão; um novo cadastro não é
  // bloqueado por elas nem as sobrescreve. Registros de outros
  // concursos não aparecem aqui e não bloqueiam este concurso.
  const uncertainDeletionsForContest = uncertainDeletions.filter(
    (deletion) => deletion.concursoId === concursoId,
  )

  const uncertainEditsForContest = uncertainEdits.filter(
    (edit) => edit.concursoId === concursoId,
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
  const [editResultsByKey, setEditResultsByKey] = useState<
    Record<string, EditReconciliationState>
  >({})
  const [editResolution, setEditResolution] = useState<{
    concursoId: number
    disciplineId: number
    action: EditResolutionAction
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

  const editReconciliationResults: Record<
    number,
    EditReconciliationState
  > = {}

  for (const edit of uncertainEditsForContest) {
    const result = editResultsByKey[`${concursoId}:${edit.disciplineId}`]

    if (result) {
      editReconciliationResults[edit.disciplineId] = result
    }
  }

  const editResolutionInProgress =
    editResolution?.concursoId === concursoId
      ? {
          disciplineId: editResolution.disciplineId,
          action: editResolution.action,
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
      disciplineName?: string,
    ): Promise<ConcursoDisciplina> => {
      // Bloqueio individual e cruzado: somente a disciplina com
      // edição ou exclusão incerta fica protegida; as demais podem
      // ser editadas normalmente.
      if (isEditUncertain(concursoId, id)) {
        throw new Error(
          'Esta disciplina possui uma edição não reconciliada. Consulte a edição e decida como resolver antes de editar novamente.',
        )
      }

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

      try {
        const discipline = await requestPut<
          ConcursoDisciplina,
          ConcursoDisciplinaRequest
        >(`${listPath}/${id}`, normalizedRequest)

        clearEditUncertain(concursoId, id)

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
          // Registra a edição incerta em sessionStorage, com os
          // valores normalizados enviados, e devolve o estado
          // global a ocioso: o acompanhamento passa a ser somente
          // a coleção persistida, para operações independentes não
          // serem bloqueadas nem sobrescreverem o registro.
          registerEditUncertain({
            concursoId,
            disciplineId: id,
            disciplineName: disciplineName ?? normalizedRequest.nome,
            requested: normalizedRequest,
          })

          setState({ status: 'idle' })
        } else if (isHttpError(error) && error.status === 404) {
          setState({
            status: 'not-found',
            message: 'A disciplina não foi encontrada. Atualize a lista.',
          })
        } else {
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
      isEditUncertain,
      isDeleteUncertain,
      registerEditUncertain,
      clearEditUncertain,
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

      if (isEditUncertain(concursoId, discipline.id)) {
        throw new Error(
          'Esta disciplina possui uma edição não reconciliada. Consulte a edição e decida como resolver antes de excluir.',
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
      isEditUncertain,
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

    // Reconcilia somente o cadastro pendente em memória. Edições e
    // exclusões incertas persistidas nunca são selecionadas aqui:
    // elas têm fluxos próprios (reconcileEdit/reconcileDelete),
    // para as pendências coexistirem sem uma apagar a outra.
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
      {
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

    } catch (error: unknown) {
      setState((previous) => ({
        status: 'uncertain',
        mode: 'create',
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

    // Inalcançável: o cadastro sempre retorna ou lança acima. O
    // retorno explícito satisfaz o tipo de retorno.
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

      // Proteção cruzada: com edição incerta da mesma disciplina,
      // manter/excluir novamente não pode resolver por cima dela.
      if (isEditUncertain(concursoId, disciplineId)) {
        throw new Error(
          'Esta disciplina possui uma edição não reconciliada. Resolva a edição antes de resolver a exclusão.',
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
    [concursoId, uncertainDeletions, deleteResultsByKey, state, isEditUncertain],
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

  // Helpers da resolução de edições incertas, no mesmo padrão das
  // exclusões: resultado em memória por chave composta e remoção
  // da pendência sempre acompanhada do resultado associado.
  const setEditResult = useCallback(
    (
      disciplineId: number,
      result: EditReconciliationState | null,
    ): void => {
      const key = `${concursoId}:${disciplineId}`

      setEditResultsByKey((previous) => {
        if (result === null) {
          if (!(key in previous)) return previous

          const next = { ...previous }
          delete next[key]
          return next
        }

        return { ...previous, [key]: result }
      })
    },
    [concursoId, setEditResultsByKey],
  )

  const clearUncertainEdit = useCallback(
    (disciplineId: number): void => {
      clearEditUncertain(concursoId, disciplineId)
      setEditResult(disciplineId, null)
    },
    [clearEditUncertain, concursoId, setEditResult],
  )

  // Pré-condições compartilhadas da resolução manual (usar dados
  // atuais ou reaplicar): registro pendente, resultado 'different'
  // atual e nenhuma operação incompatível em andamento ou
  // pendente. Com sync-failed/not-found global ativo, resolver não
  // pode sobrescrever esse estado; a consulta continua liberada.
  const ensureEditResolutionAvailable = useCallback(
    (disciplineId: number): UncertainDisciplineEdit => {
      if (submissionInProgressRef.current) {
        throw new Error(
          'Aguarde a operação de disciplina em andamento antes de resolver a edição.',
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
          'Reconcilie a operação anterior antes de resolver a edição.',
        )
      }

      if (
        state.status === 'sync-failed' ||
        state.status === 'not-found'
      ) {
        throw new Error(
          'Atualize a lista antes de resolver a edição incerta.',
        )
      }

      // Proteção cruzada: com exclusão incerta da mesma disciplina,
      // a edição não pode ser resolvida por cima dela.
      if (isDeleteUncertain(concursoId, disciplineId)) {
        throw new Error(
          'Esta disciplina possui uma exclusão não reconciliada. Resolva a exclusão antes de resolver a edição.',
        )
      }

      const record = uncertainEdits.find(
        (edit) =>
          edit.concursoId === concursoId &&
          edit.disciplineId === disciplineId,
      )

      if (!record) {
        throw new Error(
          'Não existe uma edição incerta desta disciplina para resolver.',
        )
      }

      const result = editResultsByKey[`${concursoId}:${disciplineId}`]

      if (result?.status !== 'different') {
        throw new Error(
          'Consulte a disciplina antes de decidir como resolver a edição incerta.',
        )
      }

      return record
    },
    [concursoId, uncertainEdits, editResultsByKey, state, isDeleteUncertain],
  )

  // Reconciliação específica de uma edição incerta persistida.
  // Nunca reenvia o PUT e nunca sobrescreve o estado global: um
  // cadastro incerto pendente, com seu possibleMatch, sobrevive.
  const reconcileEdit = useCallback(
    async (
      disciplineId: number,
    ): Promise<EditReconciliationResult> => {
      if (submissionInProgressRef.current) {
        throw new Error(
          'Aguarde a operação de disciplina em andamento antes de reconciliar.',
        )
      }

      if (reconciliationInProgressRef.current) {
        throw new Error('Já existe uma reconciliação em andamento.')
      }

      const record = uncertainEdits.find(
        (edit) =>
          edit.concursoId === concursoId &&
          edit.disciplineId === disciplineId,
      )

      if (!record) {
        throw new Error(
          'Não existe uma edição incerta desta disciplina para reconciliar.',
        )
      }

      reconciliationInProgressRef.current = true
      setIsReconciling(true)
      setEditResolution({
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

        if (matchesRequest(discipline, record.requested)) {
          // O estado desejado já foi atingido: remove somente esta
          // pendência, sem enviar outro PUT.
          clearUncertainEdit(disciplineId)

          return { status: 'updated', discipline }
        }

        setEditResult(disciplineId, {
          status: 'different',
          discipline,
        })

        return { status: 'different', discipline }
      } catch (error: unknown) {
        if (isHttpError(error) && error.status === 404) {
          clearUncertainEdit(disciplineId)

          return { status: 'missing' }
        }

        const message = getErrorMessage(
          error,
          'Não foi possível consultar a disciplina para reconciliar a edição.',
        )

        setEditResult(disciplineId, {
          status: 'unavailable',
          message,
        })

        return { status: 'unavailable', message }
      } finally {
        reconciliationInProgressRef.current = false
        setIsReconciling(false)
        setEditResolution(null)
      }
    },
    [
      uncertainEdits,
      concursoId,
      requestGet,
      listPath,
      clearUncertainEdit,
      setEditResult,
      setIsReconciling,
      setEditResolution,
    ],
  )

  // Decisão explícita de usar os dados atuais do servidor,
  // descartando a intenção de alteração original. Reconfirma com
  // nova consulta antes de remover a pendência e nunca envia PUT.
  const keepCurrentDisciplineAfterUncertainEdit = useCallback(
    async (
      disciplineId: number,
    ): Promise<KeepCurrentDisciplineResult> => {
      ensureEditResolutionAvailable(disciplineId)

      reconciliationInProgressRef.current = true
      setIsReconciling(true)
      setEditResolution({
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

        clearUncertainEdit(disciplineId)

        return { status: 'kept', discipline }
      } catch (error: unknown) {
        if (isHttpError(error) && error.status === 404) {
          clearUncertainEdit(disciplineId)

          return { status: 'missing' }
        }

        const message = getErrorMessage(
          error,
          'Não foi possível reconfirmar a disciplina para usar os dados atuais. Consulte novamente antes de decidir.',
        )

        setEditResult(disciplineId, {
          status: 'unavailable',
          message,
        })

        return { status: 'unavailable', message }
      } finally {
        reconciliationInProgressRef.current = false
        setIsReconciling(false)
        setEditResolution(null)
      }
    },
    [
      ensureEditResolutionAvailable,
      concursoId,
      requestGet,
      listPath,
      clearUncertainEdit,
      setEditResult,
      setIsReconciling,
      setEditResolution,
    ],
  )

  // Reaplicação explícita das alterações originalmente enviadas.
  // Reconfirma com nova consulta: 404 ou dados já iguais resolvem
  // sem PUT; dados ainda diferentes enviam exatamente um PUT, sem
  // limpar o registro antes. Nova falha preserva a pendência e
  // exige nova consulta antes de outra decisão.
  const retryEditAfterUncertainOutcome = useCallback(
    async (disciplineId: number): Promise<RetryEditResult> => {
      const record = ensureEditResolutionAvailable(disciplineId)

      submissionInProgressRef.current = true
      setIsSubmitting(true)
      setEditResolution({
        concursoId,
        disciplineId,
        action: 'retry',
      })

      // Edição confirmada (PUT aceito ou disciplina já ausente):
      // remove a pendência e confere a atualização da lista. Se a
      // conferência falhar, o estado global vira sync-failed e a
      // interface oferece somente atualizar a lista — sem
      // reabilitar formulário para reenviar o PUT confirmado.
      const confirmResolved = async (
        result: RetryEditResult,
      ): Promise<RetryEditResult> => {
        clearUncertainEdit(disciplineId)

        try {
          await verifyListRefresh()
        } catch {
          const syncMessage =
            result.status === 'missing'
              ? 'A disciplina não foi encontrada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.'
              : 'A disciplina foi atualizada, mas a lista não pôde ser atualizada. Atualize a lista para conferir o resultado.'

          setState({
            status: 'sync-failed',
            mode: 'edit',
            message: syncMessage,
          })

          throw new MutationSyncError(syncMessage)
        }

        if (result.status === 'updated') {
          setState({
            status: 'success',
            mode: 'edit',
            discipline: result.discipline,
          })
        }

        return result
      }

      try {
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
            return await confirmResolved({ status: 'missing' })
          }

          const message = getErrorMessage(
            error,
            'Não foi possível reconfirmar a disciplina para reaplicar as alterações. Consulte novamente antes de decidir.',
          )

          setEditResult(disciplineId, {
            status: 'unavailable',
            message,
          })

          return { status: 'unavailable', message }
        }

        if (matchesRequest(freshDiscipline, record.requested)) {
          return await confirmResolved({
            status: 'updated',
            discipline: freshDiscipline,
          })
        }

        setEditResult(disciplineId, {
          status: 'different',
          discipline: freshDiscipline,
        })

        try {
          const discipline = await requestPut<
            ConcursoDisciplina,
            ConcursoDisciplinaRequest
          >(`${listPath}/${disciplineId}`, record.requested)

          if (discipline.id !== disciplineId) {
            throw new Error(
              'A API retornou uma disciplina diferente da solicitada.',
            )
          }

          return await confirmResolved({
            status: 'updated',
            discipline,
          })
        } catch (error: unknown) {
          if (error instanceof MutationSyncError) throw error

          if (isHttpError(error) && error.status === 404) {
            return await confirmResolved({ status: 'missing' })
          }

          // Incerto ou erro HTTP definido: a pendência original
          // permanece e o resultado anterior é descartado, para
          // nenhuma decisão se apoiar em consulta velha.
          const message = isUncertainFailure(error)
            ? 'Não foi possível confirmar o resultado da reaplicação. Consulte a disciplina antes de decidir o próximo passo.'
            : getErrorMessage(
                error,
                'Não foi possível reaplicar as alterações. Consulte a disciplina antes de decidir o próximo passo.',
              )

          setEditResult(disciplineId, {
            status: 'unavailable',
            message,
          })

          return { status: 'unavailable', message }
        }
      } finally {
        submissionInProgressRef.current = false
        setIsSubmitting(false)
        setEditResolution(null)
      }
    },
    [
      ensureEditResolutionAvailable,
      concursoId,
      requestGet,
      requestPut,
      listPath,
      clearUncertainEdit,
      verifyListRefresh,
      setEditResult,
      setIsSubmitting,
      setEditResolution,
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

    // Cadastro pendente incerto não pode ser descartado. Com
    // somente edições/exclusões incertas persistidas, o reset
    // limpa o estado transitório sem remover registros nem
    // resultados de consulta; o bloqueio individual da disciplina
    // pendente vem das coleções persistidas.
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
    uncertainEdits: uncertainEditsForContest,
    isDeletePersistenceUnavailable,
    isEditPersistenceUnavailable,
    editReconciliationResults,
    editResolutionInProgress,
    createDiscipline,
    updateDiscipline,
    deleteDiscipline,
    reconcile,
    reconcileDelete,
    keepDisciplineAfterUncertainDelete,
    retryDeleteAfterUncertain,
    reconcileEdit,
    keepCurrentDisciplineAfterUncertainEdit,
    retryEditAfterUncertainOutcome,
    acceptPossibleMatch,
    reset,
  }
}
