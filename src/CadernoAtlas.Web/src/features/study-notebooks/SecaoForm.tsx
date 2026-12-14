import { useEffect, useRef, useState, type FormEvent } from 'react'
import { isMutationSyncError } from '../shared/mutationOutcome'
import type {
  SecaoCaderno,
  SecaoCadernoRequest,
  SecaoUncertainDecision,
} from './cadernoTypes'
import {
  secaoUncertainReloadWarning,
  type SecaoMutationState,
} from './useSecaoCadernoMutations'

interface SecaoFormBaseProps {
  mutationState: SecaoMutationState
  isReconciling: boolean
  onSubmit: (request: SecaoCadernoRequest) => Promise<void>
  onCancel: () => void
  onReconcile: () => Promise<void>
  onRequestDecision: (decision: SecaoUncertainDecision) => void
  onDirtyChange: (dirty: boolean) => void
}

export type SecaoFormProps =
  | (SecaoFormBaseProps & { mode: 'create'; initialValue?: never })
  | (SecaoFormBaseProps & {
      mode: 'edit'
      initialValue: Pick<SecaoCaderno, 'titulo'>
    })

function validate(titulo: string): string | null {
  const trimmed = titulo.trim()
  const length = [...trimmed].length

  if (length < 2 || length > 150) {
    return 'Informe o título da seção, com no mínimo 2 e no máximo 150 caracteres.'
  }

  if (titulo.includes('\0')) {
    return 'O título da seção contém um caractere inválido.'
  }

  return null
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'Não foi possível salvar a seção. Tente novamente.'
}

export default function SecaoForm(props: SecaoFormProps) {
  const {
    mode,
    mutationState,
    isReconciling,
    onSubmit,
    onCancel,
    onReconcile,
    onRequestDecision,
    onDirtyChange,
  } = props

  const [titulo, setTitulo] = useState(() =>
    mode === 'edit' ? props.initialValue.titulo : '',
  )
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const submissionInProgressRef = useRef(false)

  // Alteração não salva em relação ao valor inicial (comparação
  // após trim, como no envio): formulário intocado ou revertido
  // ao título original não bloqueia a navegação.
  const initialTitulo = mode === 'edit' ? props.initialValue.titulo : ''
  const dirty = titulo.trim() !== initialTitulo.trim()

  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  useEffect(
    () => () => {
      onDirtyChange(false)
    },
    [onDirtyChange],
  )

  const outcomeUnknown =
    mutationState.status === 'uncertain' && mutationState.mode === mode
  const controlsDisabled = isSubmitting || isReconciling || outcomeUnknown

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault()
    if (submissionInProgressRef.current || controlsDisabled) return

    const validationError = validate(titulo)
    setFieldError(validationError)
    setError(null)
    if (validationError) return

    submissionInProgressRef.current = true
    setIsSubmitting(true)

    try {
      await onSubmit({ titulo: titulo.trim() })
    } catch (submitError: unknown) {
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
      aria-labelledby="study-notebooks-section-form-title"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">SEÇÕES DO CADERNO</p>
          <h3 id="study-notebooks-section-form-title">
            {mode === 'create' ? 'Cadastrar nova seção' : 'Renomear seção'}
          </h3>
          <p className="panel-description">
            {mode === 'create'
              ? 'Informe o título da nova seção.'
              : 'Atualize o título da seção.'}
          </p>
        </div>
      </div>

      <form
        aria-label={
          mode === 'create'
            ? 'Formulário de cadastro de seção'
            : 'Formulário de edição de seção'
        }
        onSubmit={handleSubmit}
        noValidate
      >
        <fieldset disabled={controlsDisabled} className="border-0 p-0 m-0">
          <legend className="visually-hidden">Dados da seção</legend>
          <div className="form-field">
            <label
              className="form-label"
              htmlFor="study-notebooks-section-title"
            >
              Título da seção
            </label>
            <input
              id="study-notebooks-section-title"
              name="titulo"
              className={`form-control ${fieldError ? 'is-invalid' : ''}`}
              type="text"
              value={titulo}
              required
              autoFocus
              aria-invalid={Boolean(fieldError)}
              aria-describedby={
                fieldError
                  ? 'study-notebooks-section-title-error'
                  : 'study-notebooks-section-title-hint'
              }
              onChange={(event) => {
                setTitulo(event.target.value)
                setFieldError(null)
                setError(null)
              }}
            />
            {fieldError ? (
              <span
                id="study-notebooks-section-title-error"
                className="form-error"
                role="alert"
              >
                {fieldError}
              </span>
            ) : (
              <span
                id="study-notebooks-section-title-hint"
                className="study-notebooks-hint"
              >
                {[...titulo.trim()].length} de 150 caracteres
              </span>
            )}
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
                <p>“{mutationState.possibleMatch.titulo}”</p>
                <p>ID do cadastro: {mutationState.possibleMatch.id}</p>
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
                  <strong>Dados enviados:</strong> “
                  {mutationState.requested?.titulo ?? titulo.trim()}”
                </p>
                <p>
                  <strong>Dados atuais do servidor:</strong> “
                  {mutationState.current.titulo}”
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
              {isReconciling ? 'Consultando...' : 'Consultar antes de decidir'}
            </button>

            <p className="study-notebooks-hint">
              {secaoUncertainReloadWarning}
            </p>

            {mode === 'create' && (
              <>
                <p className="study-notebooks-hint">
                  Encerrar o acompanhamento não cancela a operação original
                  nem altera os dados no servidor. Ela pode ter sido
                  aplicada mesmo sem confirmação, e uma nova tentativa pode
                  gerar um cadastro duplicado. Consulte a lista antes de
                  iniciar outra operação.
                </p>
                <button
                  className="button button-secondary"
                  type="button"
                  disabled={isReconciling}
                  onClick={() => onRequestDecision('stop-tracking')}
                >
                  Encerrar acompanhamento e voltar às seções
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
                ? 'Cadastrar nova seção'
                : 'Salvar alterações'}
          </button>
        </div>
      </form>
    </section>
  )
}
