import { useRef, useState, type FormEvent } from 'react'
import type {
  ConcursoGerenciado,
  ConcursoGerenciadoRequest,
} from './contestManagementTypes'
import type { ContestMutationState } from './useContestManagementMutations'

type ContestFormInitialValue = Pick<
  ConcursoGerenciado,
  | 'nome'
  | 'orgao'
  | 'banca'
  | 'numeroEdital'
  | 'dataPublicacao'
  | 'dataProva'
>

interface ContestFormBaseProps {
  mutationState: ContestMutationState
  isReconciling: boolean
  onSubmit: (request: ConcursoGerenciadoRequest) => Promise<void>
  onCancel: () => void
  onReconcile: () => Promise<void>
  onAcceptPossibleMatch: () => void
  onStopTracking: () => void
}

export type ContestFormProps =
  | (ContestFormBaseProps & {
      mode: 'create'
      initialValue?: never
    })
  | (ContestFormBaseProps & {
      mode: 'edit'
      initialValue: ContestFormInitialValue
    })

interface ContestFormValues {
  nome: string
  orgao: string
  banca: string
  numeroEdital: string
  dataPublicacao: string
  dataProva: string
}

type ContestFormField = keyof ContestFormValues

type FieldErrors = Partial<Record<ContestFormField, string>>

const emptyValues: ContestFormValues = {
  nome: '',
  orgao: '',
  banca: '',
  numeroEdital: '',
  dataPublicacao: '',
  dataProva: '',
}

function toFormValues(
  initialValue?: ContestFormInitialValue,
): ContestFormValues {
  if (!initialValue) return { ...emptyValues }

  return {
    nome: initialValue.nome,
    orgao: initialValue.orgao,
    banca: initialValue.banca ?? '',
    numeroEdital: initialValue.numeroEdital ?? '',
    dataPublicacao: initialValue.dataPublicacao?.slice(0, 10) ?? '',
    dataProva: initialValue.dataProva?.slice(0, 10) ?? '',
  }
}

function validate(
  values: ContestFormValues,
  mode: ContestFormProps['mode'],
): FieldErrors {
  const errors: FieldErrors = {}

  const nome = values.nome.trim()
  const orgao = values.orgao.trim()
  const banca = values.banca.trim()
  const numeroEdital = values.numeroEdital.trim()

  const minimumLength = mode === 'edit' ? 2 : 1

  if (nome.length < minimumLength || nome.length > 150) {
    errors.nome = mode === 'edit'
      ? 'Informe o nome do concurso, com no mínimo 2 e no máximo 150 caracteres.'
      : 'Informe o nome do concurso, com no máximo 150 caracteres.'
  }

  if (orgao.length < minimumLength || orgao.length > 150) {
    errors.orgao = mode === 'edit'
      ? 'Informe o órgão, com no mínimo 2 e no máximo 150 caracteres.'
      : 'Informe o órgão, com no máximo 150 caracteres.'
  }

  if (banca.length > 100) {
    errors.banca = 'A banca deve possuir no máximo 100 caracteres.'
  }

  if (numeroEdital.length > 50) {
    errors.numeroEdital =
      'O número do edital deve possuir no máximo 50 caracteres.'
  }

  return errors
}

function toRequest(
  values: ContestFormValues,
): ConcursoGerenciadoRequest {
  return {
    nome: values.nome.trim(),
    orgao: values.orgao.trim(),
    banca: values.banca.trim() || null,
    numeroEdital: values.numeroEdital.trim() || null,
    dataPublicacao: values.dataPublicacao || null,
    dataProva: values.dataProva || null,
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'Não foi possível salvar o concurso. Tente novamente.'
}

export default function ContestForm(props: ContestFormProps) {
  const {
    mode,
    mutationState,
    isReconciling,
    onSubmit,
    onCancel,
    onReconcile,
    onAcceptPossibleMatch,
    onStopTracking,
  } = props

  const initialValue = mode === 'edit'
    ? props.initialValue
    : undefined

  const [values, setValues] = useState<ContestFormValues>(
    () => toFormValues(initialValue),
  )

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const submissionInProgressRef = useRef(false)
  const outcomeUnknown = mutationState.status === 'uncertain'

  const controlsDisabled =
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
    field: ContestFormField,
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

    const errors = validate(values, mode)
    setFieldErrors(errors)
    setError(null)

    if (Object.keys(errors).length > 0) return

    submissionInProgressRef.current = true
    setIsSubmitting(true)

    try {
      await onSubmit(toRequest(values))
    } catch (submitError: unknown) {
      setError(getErrorMessage(submitError))
    } finally {
      submissionInProgressRef.current = false
      setIsSubmitting(false)
    }
  }

  return (
    <section
      className="panel contest-management-form"
      aria-labelledby="contest-management-form-title"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">GESTÃO DE EDITAIS</p>

          <h2 id="contest-management-form-title">
            {mode === 'create'
              ? 'Cadastrar concurso'
              : 'Editar concurso'}
          </h2>

          <p className="panel-description">
            {mode === 'create'
              ? 'Informe os dados do concurso para criar um cadastro interno.'
              : 'Atualize os dados cadastrais do concurso.'}
          </p>
        </div>
      </div>

      <form
        className="contest-management-form-fields"
        aria-label={
          mode === 'create'
            ? 'Formulário de cadastro de concurso'
            : 'Formulário de edição de concurso'
        }
        onSubmit={handleSubmit}
        noValidate
      >
        <fieldset disabled={controlsDisabled} className="border-0 p-0 m-0">
          <legend className="visually-hidden">
            Dados do concurso
          </legend>

          <div className="row g-3">
            <div className="col-md-6">
              <div className="form-field">
                <label
                  className="form-label"
                  htmlFor="contest-management-name"
                >
                  Nome do concurso
                </label>

                <input
                  id="contest-management-name"
                  name="nome"
                  className={`form-control ${
                    fieldErrors.nome ? 'is-invalid' : ''
                  }`}
                  type="text"
                  value={values.nome}
                  minLength={mode === 'edit' ? 2 : 1}
                  maxLength={150}
                  required
                  aria-invalid={Boolean(fieldErrors.nome)}
                  aria-describedby={
                    fieldErrors.nome
                      ? 'contest-management-name-error'
                      : undefined
                  }
                  onChange={(event) =>
                    updateField('nome', event.target.value)
                  }
                />

                {fieldErrors.nome && (
                  <span
                    id="contest-management-name-error"
                    className="form-error"
                    role="alert"
                  >
                    {fieldErrors.nome}
                  </span>
                )}
              </div>
            </div>

            <div className="col-md-6">
              <div className="form-field">
                <label
                  className="form-label"
                  htmlFor="contest-management-organ"
                >
                  Órgão
                </label>

                <input
                  id="contest-management-organ"
                  name="orgao"
                  className={`form-control ${
                    fieldErrors.orgao ? 'is-invalid' : ''
                  }`}
                  type="text"
                  value={values.orgao}
                  minLength={mode === 'edit' ? 2 : 1}
                  maxLength={150}
                  required
                  aria-invalid={Boolean(fieldErrors.orgao)}
                  aria-describedby={
                    fieldErrors.orgao
                      ? 'contest-management-organ-error'
                      : undefined
                  }
                  onChange={(event) =>
                    updateField('orgao', event.target.value)
                  }
                />

                {fieldErrors.orgao && (
                  <span
                    id="contest-management-organ-error"
                    className="form-error"
                    role="alert"
                  >
                    {fieldErrors.orgao}
                  </span>
                )}
              </div>
            </div>

            <div className="col-md-6">
              <div className="form-field">
                <label
                  className="form-label"
                  htmlFor="contest-management-bank"
                >
                  Banca (opcional)
                </label>

                <input
                  id="contest-management-bank"
                  name="banca"
                  className={`form-control ${
                    fieldErrors.banca ? 'is-invalid' : ''
                  }`}
                  type="text"
                  value={values.banca}
                  maxLength={100}
                  aria-invalid={Boolean(fieldErrors.banca)}
                  aria-describedby={
                    fieldErrors.banca
                      ? 'contest-management-bank-error'
                      : undefined
                  }
                  onChange={(event) =>
                    updateField('banca', event.target.value)
                  }
                />

                {fieldErrors.banca && (
                  <span
                    id="contest-management-bank-error"
                    className="form-error"
                    role="alert"
                  >
                    {fieldErrors.banca}
                  </span>
                )}
              </div>
            </div>

            <div className="col-md-6">
              <div className="form-field">
                <label
                  className="form-label"
                  htmlFor="contest-management-notice"
                >
                  Número do edital (opcional)
                </label>

                <input
                  id="contest-management-notice"
                  name="numeroEdital"
                  className={`form-control ${
                    fieldErrors.numeroEdital ? 'is-invalid' : ''
                  }`}
                  type="text"
                  value={values.numeroEdital}
                  maxLength={50}
                  aria-invalid={Boolean(fieldErrors.numeroEdital)}
                  aria-describedby={
                    fieldErrors.numeroEdital
                      ? 'contest-management-notice-error'
                      : undefined
                  }
                  onChange={(event) =>
                    updateField('numeroEdital', event.target.value)
                  }
                />

                {fieldErrors.numeroEdital && (
                  <span
                    id="contest-management-notice-error"
                    className="form-error"
                    role="alert"
                  >
                    {fieldErrors.numeroEdital}
                  </span>
                )}
              </div>
            </div>

            <div className="col-md-6">
              <div className="form-field">
                <label
                  className="form-label"
                  htmlFor="contest-management-publication"
                >
                  Data de publicação (opcional)
                </label>

                <input
                  id="contest-management-publication"
                  name="dataPublicacao"
                  className="form-control"
                  type="date"
                  value={values.dataPublicacao}
                  onChange={(event) =>
                    updateField('dataPublicacao', event.target.value)
                  }
                />
              </div>
            </div>

            <div className="col-md-6">
              <div className="form-field">
                <label
                  className="form-label"
                  htmlFor="contest-management-exam"
                >
                  Data da prova (opcional)
                </label>

                <input
                  id="contest-management-exam"
                  name="dataProva"
                  className="form-control"
                  type="date"
                  value={values.dataProva}
                  onChange={(event) =>
                    updateField('dataProva', event.target.value)
                  }
                />
              </div>
            </div>
          </div>
        </fieldset>

        <p className="contest-management-form-note">
          O cadastro manual não possui origem externa. Os dados de
          proveniência dos concursos importados são preservados durante
          a edição.
        </p>

        {error && mutationState.status !== 'uncertain' && (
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
                  {mutationState.possibleMatch.orgao}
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
              Encerrar o acompanhamento não cancela a operação original nem altera
              os dados no servidor. Ela pode ter sido aplicada mesmo sem confirmação.
              Uma nova tentativa pode gerar um cadastro duplicado ou sobrescrever
              dados. Consulte a lista antes de iniciar outra operação.
            </p>

            <button
              className="button button-secondary"
              type="button"
              disabled={isReconciling}
              onClick={onStopTracking}
            >
              Encerrar acompanhamento e voltar à lista
            </button>
          </div>
        )}

        <div className="contest-management-form-actions">
          <button
            className="button button-secondary"
            type="button"
            onClick={onCancel}
            disabled={controlsDisabled}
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
                ? 'Cadastrar concurso'
                : 'Salvar alterações'}
          </button>
        </div>
      </form>
    </section>
  )
}
