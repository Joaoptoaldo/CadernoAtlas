import { useRef, useState, type FormEvent } from 'react'
import { isMutationSyncError } from '../shared/mutationOutcome'
import type { ContestTopicParentOption } from './contestTopicTree'
import type {
  ConcursoTopicoRequest,
  StatusTopicoEdital,
} from './contestTopicTypes'
import type { TopicMutationState } from './useContestTopicMutations'

const MAX_INT32 = 2_147_483_647

const STATUS_OPTIONS: StatusTopicoEdital[] = [
  'Pendente',
  'Estudando',
  'Estudado',
  'Revisar',
]

export interface ContestTopicFormInitialValue {
  descricao: string
  ordem: number
  topicoPaiId: number | null
  status: StatusTopicoEdital
}

interface ContestTopicFormProps {
  mode: 'create' | 'edit'
  initialValue: ContestTopicFormInitialValue
  // Candidatos a tópico pai calculados pelo painel com
  // buildParentOptions (na edição, já sem o próprio tópico e seus
  // descendentes). A opção "Nenhum (tópico principal)" é do
  // formulário e corresponde a topicoPaiId null.
  parentOptions: ContestTopicParentOption[]
  mutationState: TopicMutationState
  // Edição incerta persistida deste tópico: campos e Salvar
  // desabilitados, mas Cancelar liberado — a pendência continua
  // registrada no aviso do painel e pode ser reconciliada depois.
  isEditOutcomeUnknown?: boolean
  // Acompanhamento da edição incerta só em memória (armazenamento
  // da aba indisponível): não prometer recuperação após reload.
  isEditPersistenceUnavailable?: boolean
  isReconciling: boolean
  isListReady: boolean
  onSubmit: (request: ConcursoTopicoRequest) => Promise<void>
  onCancel: () => void
  onReconcile: () => Promise<void>
  onAcceptPossibleMatch: () => void
}

interface ContestTopicFormValues {
  descricao: string
  ordem: string
  // '' representa "Nenhum (tópico principal)" (topicoPaiId null);
  // qualquer outro valor é o id do tópico pai como texto do select.
  topicoPaiId: string
  status: StatusTopicoEdital
}

type ContestTopicFormField = keyof ContestTopicFormValues

type FieldErrors = Partial<Record<ContestTopicFormField, string>>

function toFormValues(
  initialValue: ContestTopicFormInitialValue,
): ContestTopicFormValues {
  return {
    descricao: initialValue.descricao,
    ordem: String(initialValue.ordem),
    topicoPaiId:
      initialValue.topicoPaiId === null
        ? ''
        : String(initialValue.topicoPaiId),
    status: initialValue.status,
  }
}

function validate(
  values: ContestTopicFormValues,
  parentOptions: ContestTopicParentOption[],
): FieldErrors {
  const errors: FieldErrors = {}

  // A validação da descrição é feita depois do trim, no cadastro e
  // na edição: uma descrição composta apenas por espaços é inválida.
  // No PUT o backend não valida após o Trim(), então esta é a
  // barreira que impede gravar uma descrição vazia.
  const descricao = values.descricao.trim()

  if (descricao.length < 2 || descricao.length > 500) {
    errors.descricao =
      'Informe a descrição do tópico, com no mínimo 2 e no máximo 500 caracteres.'
  }

  // A ordem é um inteiro entre 0 e o teto do Int32 do contrato:
  // negativos são proibidos pela API, mas a ordem não precisa ser
  // única entre os irmãos.
  const ordemValue = values.ordem.trim()
  const ordem = Number(ordemValue)

  if (
    !/^-?\d+$/.test(ordemValue) ||
    !Number.isSafeInteger(ordem) ||
    ordem < 0 ||
    ordem > MAX_INT32
  ) {
    errors.ordem =
      'Informe a ordem como um número inteiro entre 0 e 2147483647.'
  }

  // O pai precisa ser "nenhum" ou um dos candidatos oferecidos. Na
  // edição os candidatos já excluem o próprio tópico e seus
  // descendentes, então um valor fora da lista só aparece se o
  // contexto mudou com o formulário aberto.
  if (
    values.topicoPaiId !== '' &&
    !parentOptions.some(
      (option) => option.id === Number(values.topicoPaiId),
    )
  ) {
    errors.topicoPaiId = 'Selecione um tópico pai válido.'
  }

  return errors
}

function toRequest(values: ContestTopicFormValues): ConcursoTopicoRequest {
  return {
    descricao: values.descricao.trim(),
    ordem: Number.parseInt(values.ordem.trim(), 10),
    topicoPaiId:
      values.topicoPaiId === '' ? null : Number(values.topicoPaiId),
    status: values.status,
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'Não foi possível salvar o tópico. Tente novamente.'
}

export default function ContestTopicForm({
  mode,
  initialValue,
  parentOptions,
  mutationState,
  isEditOutcomeUnknown = false,
  isEditPersistenceUnavailable = false,
  isReconciling,
  isListReady,
  onSubmit,
  onCancel,
  onReconcile,
  onAcceptPossibleMatch,
}: ContestTopicFormProps) {
  const [values, setValues] = useState<ContestTopicFormValues>(() =>
    toFormValues(initialValue),
  )

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const submissionInProgressRef = useRef(false)
  const outcomeUnknown = mutationState.status === 'uncertain'
  const syncFailed = mutationState.status === 'sync-failed'

  // Campos e envio ficam desabilitados enquanto a lista não está
  // pronta ou há operação em andamento/incerta. Cancelar é
  // navegação, não mutação: continua disponível com a lista não
  // pronta ou após falha de sincronização, e só bloqueia durante
  // submissão, reconciliação ou resultado incerto.
  const controlsDisabled =
    !isListReady ||
    isSubmitting ||
    isReconciling ||
    outcomeUnknown ||
    isEditOutcomeUnknown ||
    syncFailed
  // Cancelar só bloqueia durante submissão, reconciliação ou
  // cadastro incerto (estado global, sem persistência). Na edição
  // incerta o registro está persistido e o aviso do painel mantém
  // a pendência visível após cancelar.
  const navigationDisabled =
    isSubmitting || isReconciling || outcomeUnknown

  async function handleReconcile(): Promise<void> {
    if ((!outcomeUnknown && !isEditOutcomeUnknown) || isReconciling) return

    try {
      await onReconcile()
    } catch {
      // O hook mantém a incerteza e apresenta o erro da reconciliação.
    }
  }

  function updateField<Field extends ContestTopicFormField>(
    field: Field,
    value: ContestTopicFormValues[Field],
  ): void {
    setValues((previous) => ({
      ...previous,
      [field]: value,
    }))

    setFieldErrors((previous) => {
      if (!previous[field]) return previous

      const next = { ...previous }
      delete next[field]
      return next
    })

    setError(null)
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault()

    if (submissionInProgressRef.current || controlsDisabled) return

    const errors = validate(values, parentOptions)
    setFieldErrors(errors)
    setError(null)

    if (Object.keys(errors).length > 0) return

    submissionInProgressRef.current = true
    setIsSubmitting(true)

    try {
      await onSubmit(toRequest(values))
    } catch (submitError: unknown) {
      // A falha de sincronização já é exibida no aviso próprio do
      // painel; não deve aparecer como erro do formulário.
      if (isMutationSyncError(submitError)) return

      setError(getErrorMessage(submitError))
    } finally {
      submissionInProgressRef.current = false
      setIsSubmitting(false)
    }
  }

  return (
    <section
      className="panel contest-management-form"
      aria-labelledby="contest-topic-form-title"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">TÓPICOS DO EDITAL</p>

          <h2 id="contest-topic-form-title">
            {mode === 'create' ? 'Cadastrar tópico' : 'Editar tópico'}
          </h2>

          <p className="panel-description">
            {mode === 'create'
              ? 'Informe a descrição, a ordem entre os irmãos, o tópico pai e o status de estudo.'
              : 'Atualize a descrição, a ordem entre os irmãos, o tópico pai e o status de estudo.'}
          </p>
        </div>
      </div>

      <form
        className="contest-management-form-fields"
        aria-label={
          mode === 'create'
            ? 'Formulário de cadastro de tópico'
            : 'Formulário de edição de tópico'
        }
        onSubmit={handleSubmit}
        noValidate
      >
        <fieldset disabled={controlsDisabled} className="border-0 p-0 m-0">
          <legend className="visually-hidden">Dados do tópico</legend>

          <div className="row g-3">
            <div className="col-md-8">
              <div className="form-field">
                <label
                  className="form-label"
                  htmlFor="contest-topic-description"
                >
                  Descrição do tópico
                </label>

                <input
                  id="contest-topic-description"
                  name="descricao"
                  className={`form-control ${
                    fieldErrors.descricao ? 'is-invalid' : ''
                  }`}
                  type="text"
                  value={values.descricao}
                  minLength={2}
                  maxLength={500}
                  required
                  aria-invalid={Boolean(fieldErrors.descricao)}
                  aria-describedby={
                    fieldErrors.descricao
                      ? 'contest-topic-description-error'
                      : undefined
                  }
                  onChange={(event) =>
                    updateField('descricao', event.target.value)
                  }
                />

                {fieldErrors.descricao && (
                  <span
                    id="contest-topic-description-error"
                    className="form-error"
                    role="alert"
                  >
                    {fieldErrors.descricao}
                  </span>
                )}
              </div>
            </div>

            <div className="col-md-4">
              <div className="form-field">
                <label
                  className="form-label"
                  htmlFor="contest-topic-order"
                >
                  Ordem de apresentação
                </label>

                <input
                  id="contest-topic-order"
                  name="ordem"
                  className={`form-control ${
                    fieldErrors.ordem ? 'is-invalid' : ''
                  }`}
                  type="number"
                  step={1}
                  min={0}
                  value={values.ordem}
                  required
                  aria-invalid={Boolean(fieldErrors.ordem)}
                  aria-describedby={
                    fieldErrors.ordem
                      ? 'contest-topic-order-error'
                      : undefined
                  }
                  onChange={(event) =>
                    updateField('ordem', event.target.value)
                  }
                />

                {fieldErrors.ordem && (
                  <span
                    id="contest-topic-order-error"
                    className="form-error"
                    role="alert"
                  >
                    {fieldErrors.ordem}
                  </span>
                )}
              </div>
            </div>

            <div className="col-md-8">
              <div className="form-field">
                <label
                  className="form-label"
                  htmlFor="contest-topic-parent"
                >
                  Tópico pai
                </label>

                <select
                  id="contest-topic-parent"
                  name="topicoPaiId"
                  className={`form-control ${
                    fieldErrors.topicoPaiId ? 'is-invalid' : ''
                  }`}
                  value={values.topicoPaiId}
                  aria-invalid={Boolean(fieldErrors.topicoPaiId)}
                  aria-describedby={
                    fieldErrors.topicoPaiId
                      ? 'contest-topic-parent-error'
                      : undefined
                  }
                  onChange={(event) =>
                    updateField('topicoPaiId', event.target.value)
                  }
                >
                  <option value="">Nenhum (tópico principal)</option>
                  {parentOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.path}
                    </option>
                  ))}
                </select>

                {fieldErrors.topicoPaiId && (
                  <span
                    id="contest-topic-parent-error"
                    className="form-error"
                    role="alert"
                  >
                    {fieldErrors.topicoPaiId}
                  </span>
                )}
              </div>
            </div>

            <div className="col-md-4">
              <div className="form-field">
                <label
                  className="form-label"
                  htmlFor="contest-topic-status"
                >
                  Status de estudo
                </label>

                <select
                  id="contest-topic-status"
                  name="status"
                  className="form-control"
                  value={values.status}
                  onChange={(event) =>
                    updateField(
                      'status',
                      event.target.value as StatusTopicoEdital,
                    )
                  }
                >
                  {STATUS_OPTIONS.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </fieldset>

        <p className="contest-management-form-note">
          A ordem é apenas uma sugestão de apresentação entre os tópicos
          irmãos e pode ser alterada. O contrato não exige ordem única.
        </p>

        {error &&
          mutationState.status !== 'uncertain' &&
          !isEditOutcomeUnknown && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        {isEditOutcomeUnknown && (
          <div className="contest-management-uncertain" role="alert">
            <strong>Resultado da edição ainda não confirmado</strong>
            <p>
              {isEditPersistenceUnavailable
                ? 'A edição deste tópico não foi confirmada e o acompanhamento está apenas em memória: o armazenamento da aba está indisponível, então a pendência pode não ser recuperada se a página for recarregada. Consulte o tópico antes de tentar novamente; a edição não será repetida automaticamente. Tópicos independentes continuam gerenciáveis.'
                : 'A edição deste tópico não foi confirmada e permanece registrada nesta aba, inclusive se a página for recarregada. Consulte o tópico antes de tentar novamente; a edição não será repetida automaticamente. Tópicos independentes continuam gerenciáveis.'}
            </p>

            <button
              className="button button-primary"
              type="button"
              disabled={isReconciling}
              onClick={() => void handleReconcile()}
            >
              {isReconciling
                ? 'Consultando...'
                : 'Consultar antes de tentar novamente'}
            </button>
          </div>
        )}

        {outcomeUnknown && mutationState.status === 'uncertain' && (
          <div className="contest-management-uncertain" role="alert">
            <strong>Resultado da operação ainda não confirmado</strong>
            <p>{mutationState.message}</p>

            {mutationState.reconciliationError && (
              <p>{mutationState.reconciliationError}</p>
            )}

            {mutationState.possibleMatch && mode === 'create' && (
              <div className="contest-management-possible-match">
                <strong>Registro encontrado</strong>
                <p>
                  {mutationState.possibleMatch.descricao}
                  {' — '}
                  Ordem {mutationState.possibleMatch.ordem}
                </p>
                <p>ID do cadastro: {mutationState.possibleMatch.id}</p>
                <button
                  className="button button-primary"
                  type="button"
                  disabled={isReconciling}
                  onClick={onAcceptPossibleMatch}
                >
                  Usar este cadastro existente
                </button>
              </div>
            )}

            <button
              className="button button-primary"
              type="button"
              disabled={isReconciling}
              onClick={() => void handleReconcile()}
            >
              {isReconciling
                ? 'Consultando...'
                : 'Consultar antes de tentar novamente'}
            </button>

            <p className="contest-management-form-note">
              O formulário permanece bloqueado até a reconciliação. A
              operação original não foi cancelada e pode ter sido
              aplicada no servidor; uma nova tentativa pode gerar um
              cadastro duplicado ou sobrescrever dados. Consulte a
              lista antes de iniciar outra operação.
            </p>
          </div>
        )}

        <div className="contest-management-form-actions">
          <button
            className="button button-secondary"
            type="button"
            onClick={onCancel}
            disabled={navigationDisabled}
          >
            Cancelar
          </button>

          <button
            className="button button-primary"
            type="submit"
            disabled={controlsDisabled}
          >
            {isSubmitting
              ? 'Salvando…'
              : mode === 'create'
                ? 'Cadastrar tópico'
                : 'Salvar alterações'}
          </button>
        </div>
      </form>
    </section>
  )
}
