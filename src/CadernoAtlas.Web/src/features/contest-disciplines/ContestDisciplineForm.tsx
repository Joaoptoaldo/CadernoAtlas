import { useRef, useState, type FormEvent } from 'react'
import { isMutationSyncError } from '../shared/mutationOutcome'
import type { ConcursoDisciplinaRequest } from './contestDisciplineTypes'
import type { DisciplineMutationState } from './useContestDisciplineMutations'

const MIN_INT32 = -2_147_483_648
const MAX_INT32 = 2_147_483_647

export interface ContestDisciplineFormInitialValue {
  nome: string
  ordem: number
}

interface ContestDisciplineFormProps {
  mode: 'create' | 'edit'
  initialValue: ContestDisciplineFormInitialValue
  mutationState: DisciplineMutationState
  // Edição incerta persistida justamente desta disciplina: campos
  // e Salvar desabilitados, mas Cancelar liberado — a pendência
  // continua registrada no aviso do painel.
  isEditOutcomeUnknown?: boolean
  // Aviso de persistência indisponível ainda não reconhecido:
  // campos e Salvar desabilitados (o envio já era bloqueado no
  // painel, mas sem retorno junto ao formulário), Cancelar
  // liberado e valores preservados para enviar após reconhecer.
  isPersistenceWarningPending?: boolean
  isReconciling: boolean
  isListReady: boolean
  onSubmit: (request: ConcursoDisciplinaRequest) => Promise<void>
  onCancel: () => void
  onReconcile: () => Promise<void>
  onAcceptPossibleMatch: () => void
}

interface ContestDisciplineFormValues {
  nome: string
  ordem: string
}

type ContestDisciplineFormField = keyof ContestDisciplineFormValues

type FieldErrors = Partial<Record<ContestDisciplineFormField, string>>

function toFormValues(
  initialValue: ContestDisciplineFormInitialValue,
): ContestDisciplineFormValues {
  return {
    nome: initialValue.nome,
    ordem: String(initialValue.ordem),
  }
}

function validate(values: ContestDisciplineFormValues): FieldErrors {
  const errors: FieldErrors = {}

  // A validação do nome é feita depois do trim: um nome composto
  // apenas por espaços é inválido, porque o backend valida o valor
  // bruto antes de aplicar o Trim().
  const nome = values.nome.trim()

  if (nome.length < 2 || nome.length > 120) {
    errors.nome =
      'Informe o nome da disciplina, com no mínimo 2 e no máximo 120 caracteres.'
  }

  const ordemValue = values.ordem.trim()
  const ordem = Number(ordemValue)

  if (
    !/^-?\d+$/.test(ordemValue) ||
    !Number.isSafeInteger(ordem) ||
    ordem < MIN_INT32 ||
    ordem > MAX_INT32
  ) {
    errors.ordem =
      'Informe a ordem como um número inteiro entre -2147483648 e 2147483647.'
  }

  return errors
}

function toRequest(
  values: ContestDisciplineFormValues,
): ConcursoDisciplinaRequest {
  return {
    nome: values.nome.trim(),
    ordem: Number.parseInt(values.ordem.trim(), 10),
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'Não foi possível salvar a disciplina. Tente novamente.'
}

export default function ContestDisciplineForm({
  mode,
  initialValue,
  mutationState,
  isEditOutcomeUnknown = false,
  isPersistenceWarningPending = false,
  isReconciling,
  isListReady,
  onSubmit,
  onCancel,
  onReconcile,
  onAcceptPossibleMatch,
}: ContestDisciplineFormProps) {
  const [values, setValues] = useState<ContestDisciplineFormValues>(() =>
    toFormValues(initialValue),
  )

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const submissionInProgressRef = useRef(false)
  const outcomeUnknown = mutationState.status === 'uncertain'
  const syncFailed = mutationState.status === 'sync-failed'

  const controlsDisabled =
    !isListReady ||
    isSubmitting ||
    isReconciling ||
    outcomeUnknown ||
    isEditOutcomeUnknown ||
    isPersistenceWarningPending ||
    syncFailed
  const navigationDisabled =
    isSubmitting || isReconciling || outcomeUnknown

  async function handleReconcile(): Promise<void> {
    if (!outcomeUnknown || isReconciling) return

    try {
      await onReconcile()
    } catch {
      // O hook mantém a incerteza e apresenta o erro da reconciliação.
    }
  }

  function updateField(
    field: ContestDisciplineFormField,
    value: string,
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

    const errors = validate(values)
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
      aria-labelledby="contest-discipline-form-title"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">DISCIPLINAS DO EDITAL</p>

          <h2 id="contest-discipline-form-title">
            {mode === 'create'
              ? 'Cadastrar disciplina'
              : 'Editar disciplina'}
          </h2>

          <p className="panel-description">
            {mode === 'create'
              ? 'Informe o nome e a ordem de apresentação da disciplina.'
              : 'Atualize o nome e a ordem de apresentação da disciplina.'}
          </p>
        </div>
      </div>

      <form
        className="contest-management-form-fields"
        aria-label={
          mode === 'create'
            ? 'Formulário de cadastro de disciplina'
            : 'Formulário de edição de disciplina'
        }
        onSubmit={handleSubmit}
        noValidate
      >
        <fieldset disabled={controlsDisabled} className="border-0 p-0 m-0">
          <legend className="visually-hidden">
            Dados da disciplina
          </legend>

          <div className="row g-3">
            <div className="col-md-8">
              <div className="form-field">
                <label
                  className="form-label"
                  htmlFor="contest-discipline-name"
                >
                  Nome da disciplina
                </label>

                <input
                  id="contest-discipline-name"
                  name="nome"
                  className={`form-control ${
                    fieldErrors.nome ? 'is-invalid' : ''
                  }`}
                  type="text"
                  value={values.nome}
                  minLength={2}
                  maxLength={120}
                  required
                  aria-invalid={Boolean(fieldErrors.nome)}
                  aria-describedby={
                    fieldErrors.nome
                      ? 'contest-discipline-name-error'
                      : undefined
                  }
                  onChange={(event) =>
                    updateField('nome', event.target.value)
                  }
                />

                {fieldErrors.nome && (
                  <span
                    id="contest-discipline-name-error"
                    className="form-error"
                    role="alert"
                  >
                    {fieldErrors.nome}
                  </span>
                )}
              </div>
            </div>

            <div className="col-md-4">
              <div className="form-field">
                <label
                  className="form-label"
                  htmlFor="contest-discipline-order"
                >
                  Ordem de apresentação
                </label>

                <input
                  id="contest-discipline-order"
                  name="ordem"
                  className={`form-control ${
                    fieldErrors.ordem ? 'is-invalid' : ''
                  }`}
                  type="number"
                  step={1}
                  value={values.ordem}
                  required
                  aria-invalid={Boolean(fieldErrors.ordem)}
                  aria-describedby={
                    fieldErrors.ordem
                      ? 'contest-discipline-order-error'
                      : undefined
                  }
                  onChange={(event) =>
                    updateField('ordem', event.target.value)
                  }
                />

                {fieldErrors.ordem && (
                  <span
                    id="contest-discipline-order-error"
                    className="form-error"
                    role="alert"
                  >
                    {fieldErrors.ordem}
                  </span>
                )}
              </div>
            </div>
          </div>
        </fieldset>

        <p className="contest-management-form-note">
          A ordem é apenas uma sugestão de apresentação e pode ser
          alterada. O contrato não exige ordem única nem valor mínimo.
        </p>

        {error &&
          mutationState.status !== 'uncertain' &&
          !isEditOutcomeUnknown && (
          <p className="form-error" role="alert">
            {error}
          </p>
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
                  {mutationState.possibleMatch.nome}
                  {' — '}
                  Ordem {mutationState.possibleMatch.ordem}
                </p>
                <p>
                  ID do cadastro: {mutationState.possibleMatch.id}
                </p>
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

        {isEditOutcomeUnknown && (
          <div className="contest-management-uncertain" role="alert">
            <strong>Resultado da edição ainda não confirmado</strong>
            <p>
              A edição foi registrada como pendente e o formulário
              ficou protegido para não salvar novamente sem
              consultar. Você pode cancelar: a pendência continua
              no aviso da disciplina, onde é possível consultar e
              decidir como resolver.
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
                ? 'Cadastrar disciplina'
                : 'Salvar alterações'}
          </button>
        </div>
      </form>
    </section>
  )
}
