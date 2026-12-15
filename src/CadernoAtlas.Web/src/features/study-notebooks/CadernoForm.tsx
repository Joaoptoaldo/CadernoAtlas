import { useRef, useState, type FormEvent } from 'react'
import { isMutationSyncError } from '../shared/mutationOutcome'
import type {
  Caderno,
  CadernoRequest,
  CadernoUncertainDecision,
} from './cadernoTypes'
import {
  cadernoUncertainReloadWarning,
  type CadernoMutationState,
} from './useCadernoMutations'

type CadernoFormInitialValue = Pick<Caderno, 'titulo' | 'descricao'>

interface CadernoFormBaseProps {
  mutationState: CadernoMutationState
  isReconciling: boolean
  onSubmit: (request: CadernoRequest) => Promise<void>
  onCancel: () => void
  onReconcile: () => Promise<void>
  onRequestDecision: (decision: CadernoUncertainDecision) => void
}

export type CadernoFormProps =
  | (CadernoFormBaseProps & {
      mode: 'create'
      initialValue?: never
    })
  | (CadernoFormBaseProps & {
      mode: 'edit'
      initialValue: CadernoFormInitialValue
    })

interface CadernoFormValues {
  titulo: string
  descricao: string
}

type CadernoFormField = keyof CadernoFormValues
type FieldErrors = Partial<Record<CadernoFormField, string>>

function validate(values: CadernoFormValues): FieldErrors {
  const errors: FieldErrors = {}
  const titulo = values.titulo.trim()

  if (titulo.length < 2 || titulo.length > 150) {
    errors.titulo =
      'Informe o título do caderno de estudo, com no mínimo 2 e no máximo 150 caracteres.'
  }

  if (values.descricao.length > 1000) {
    errors.descricao =
      'A descrição deve possuir no máximo 1000 caracteres.'
  }

  return errors
}

function toRequest(values: CadernoFormValues): CadernoRequest {
  return {
    titulo: values.titulo.trim(),
    descricao: values.descricao.trim() || null,
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'Não foi possível salvar o caderno de estudo. Tente novamente.'
}

function describeValues(values: CadernoRequest): string {
  return values.descricao
    ? `“${values.titulo}” — ${values.descricao}`
    : `“${values.titulo}” (sem descrição)`
}

export default function CadernoForm(props: CadernoFormProps) {
  const {
    mode,
    mutationState,
    isReconciling,
    onSubmit,
    onCancel,
    onReconcile,
    onRequestDecision,
  } = props

  const initialValue = mode === 'edit' ? props.initialValue : undefined

  const [values, setValues] = useState<CadernoFormValues>(() => ({
    titulo: initialValue?.titulo ?? '',
    descricao: initialValue?.descricao ?? '',
  }))
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const submissionInProgressRef = useRef(false)
  const outcomeUnknown =
    mutationState.status === 'uncertain' &&
    mutationState.mode === mode

  const controlsDisabled =
    isSubmitting || isReconciling || outcomeUnknown

  function updateField(field: CadernoFormField, value: string): void {
    setValues((previous) => ({ ...previous, [field]: value }))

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
      // A operação foi confirmada e só a lista falhou: o aviso de
      // sincronização é apresentado fora do formulário, que é
      // fechado para não permitir reenviar a operação.
      if (isMutationSyncError(submitError)) return

      setError(getErrorMessage(submitError))
    } finally {
      submissionInProgressRef.current = false
      setIsSubmitting(false)
    }
  }

  return (
    <section
      className="panel study-notebooks-form"
      aria-labelledby="study-notebooks-form-title"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">CADERNOS DE ESTUDO</p>
          <h2 id="study-notebooks-form-title">
            {mode === 'create'
              ? 'Cadastrar caderno de estudo'
              : 'Editar caderno de estudo'}
          </h2>
          <p className="panel-description">
            {mode === 'create'
              ? 'Informe o título e, se quiser, uma descrição.'
              : 'Atualize o título e a descrição do caderno de estudo.'}
          </p>
        </div>
      </div>

      <form
        aria-label={
          mode === 'create'
            ? 'Formulário de cadastro de caderno de estudo'
            : 'Formulário de edição de caderno de estudo'
        }
        onSubmit={handleSubmit}
        noValidate
      >
        <fieldset disabled={controlsDisabled} className="border-0 p-0 m-0">
          <legend className="visually-hidden">
            Dados do caderno de estudo
          </legend>

          <div className="row g-3">
            <div className="col-md-6">
              <div className="form-field">
                <label
                  className="form-label"
                  htmlFor="study-notebooks-title"
                >
                  Título do caderno de estudo
                </label>
                <input
                  id="study-notebooks-title"
                  name="titulo"
                  className={`form-control ${
                    fieldErrors.titulo ? 'is-invalid' : ''
                  }`}
                  type="text"
                  value={values.titulo}
                  minLength={2}
                  required
                  autoFocus
                  aria-invalid={Boolean(fieldErrors.titulo)}
                  aria-describedby={
                    fieldErrors.titulo
                      ? 'study-notebooks-title-error'
                      : undefined
                  }
                  onChange={(event) =>
                    updateField('titulo', event.target.value)
                  }
                />
                {fieldErrors.titulo && (
                  <span
                    id="study-notebooks-title-error"
                    className="form-error"
                    role="alert"
                  >
                    {fieldErrors.titulo}
                  </span>
                )}
              </div>
            </div>

            <div className="col-md-6">
              <div className="form-field">
                <label
                  className="form-label"
                  htmlFor="study-notebooks-description"
                >
                  Descrição (opcional)
                </label>
                <textarea
                  id="study-notebooks-description"
                  name="descricao"
                  className={`form-control ${
                    fieldErrors.descricao ? 'is-invalid' : ''
                  }`}
                  value={values.descricao}
                  rows={3}
                  aria-invalid={Boolean(fieldErrors.descricao)}
                  aria-describedby={
                    fieldErrors.descricao
                      ? 'study-notebooks-description-error'
                      : 'study-notebooks-description-hint'
                  }
                  onChange={(event) =>
                    updateField('descricao', event.target.value)
                  }
                />
                {fieldErrors.descricao ? (
                  <span
                    id="study-notebooks-description-error"
                    className="form-error"
                    role="alert"
                  >
                    {fieldErrors.descricao}
                  </span>
                ) : (
                  <span
                    id="study-notebooks-description-hint"
                    className="study-notebooks-hint"
                  >
                    {values.descricao.length} de 1000 caracteres
                  </span>
                )}
              </div>
            </div>
          </div>
        </fieldset>

        {error && !outcomeUnknown && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        {outcomeUnknown && mutationState.status === 'uncertain' && (
          <div className="study-notebooks-uncertain" role="alert">
            <strong>Resultado da operação ainda não confirmado</strong>
            <p>{mutationState.message}</p>

            {mutationState.reconciliationError && (
              <p>{mutationState.reconciliationError}</p>
            )}

            {mutationState.possibleMatch && mode === 'create' && (
              <div className="study-notebooks-possible-match">
                <strong>Registro encontrado</strong>
                <p>
                  {describeValues({
                    titulo: mutationState.possibleMatch.titulo,
                    descricao: mutationState.possibleMatch.descricao,
                  })}
                </p>
                <p>
                  ID do cadastro: {mutationState.possibleMatch.id}
                </p>
                <button
                  className="button button-primary"
                  type="button"
                  disabled={isReconciling}
                  onClick={() => onRequestDecision('accept-match')}
                >
                  Usar este cadastro existente
                </button>
              </div>
            )}

            {mutationState.current && mode === 'edit' && (
              <div className="study-notebooks-possible-match">
                <p>
                  <strong>Dados enviados:</strong>{' '}
                  {mutationState.requested
                    ? describeValues(mutationState.requested)
                    : describeValues(toRequest(values))}
                </p>
                <p>
                  <strong>Dados atuais do servidor:</strong>{' '}
                  {describeValues({
                    titulo: mutationState.current.titulo,
                    descricao: mutationState.current.descricao,
                  })}
                </p>
                <div className="study-notebooks-actions">
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={isReconciling}
                    onClick={() => onRequestDecision('keep-current')}
                  >
                    Usar dados atuais do servidor
                  </button>
                  <button
                    className="button button-primary"
                    type="button"
                    disabled={isReconciling}
                    onClick={() => onRequestDecision('reapply')}
                  >
                    Reaplicar minhas alterações
                  </button>
                </div>
              </div>
            )}

            <button
              className="button button-primary"
              type="button"
              disabled={isReconciling}
              onClick={() => void onReconcile()}
            >
              {isReconciling
                ? 'Consultando...'
                : 'Consultar antes de decidir'}
            </button>

            <p className="study-notebooks-hint">
              {cadernoUncertainReloadWarning}
            </p>

            {mode === 'create' && (
              <>
                <p className="study-notebooks-hint">
                  Encerrar o acompanhamento não cancela a operação
                  original nem altera os dados no servidor. Ela pode
                  ter sido aplicada mesmo sem confirmação, e uma nova
                  tentativa pode gerar um cadastro duplicado. Consulte
                  a lista antes de iniciar outra operação.
                </p>
                <button
                  className="button button-secondary"
                  type="button"
                  disabled={isReconciling}
                  onClick={() => onRequestDecision('stop-tracking')}
                >
                  Encerrar acompanhamento e voltar à lista
                </button>
              </>
            )}
          </div>
        )}

        <div className="study-notebooks-actions">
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
                ? 'Cadastrar caderno de estudo'
                : 'Salvar alterações'}
          </button>
        </div>
      </form>
    </section>
  )
}
