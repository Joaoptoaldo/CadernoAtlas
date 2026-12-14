import { useEffect, useRef, useState, type FormEvent } from 'react'
import type {
  AnotacaoCaderno,
  AnotacaoCadernoRequest,
  AnotacaoUncertainDecision,
} from './cadernoTypes'
import AnotacaoEditorVisual from './AnotacaoEditorVisual'
import {
  anotacaoUncertainReloadWarning,
  isDotNetWhitespaceOnly,
  trimDotNetWhitespace,
  type AnotacaoMutationState,
} from './useAnotacaoCadernoMutations'

interface AnotacaoFormBaseProps {
  mutationState: AnotacaoMutationState
  isReconciling: boolean
  onSubmit: (request: AnotacaoCadernoRequest) => Promise<void>
  onCancel: () => void
  onReconcile: () => Promise<void>
  onRequestDecision: (decision: AnotacaoUncertainDecision) => void
  onDirtyChange: (dirty: boolean) => void
}

export type AnotacaoFormProps =
  | (AnotacaoFormBaseProps & { mode: 'create'; initialValue?: never })
  | (AnotacaoFormBaseProps & {
      mode: 'edit'
      initialValue: Pick<AnotacaoCaderno, 'titulo' | 'conteudoMarkdown'>
    })

// Construções que o editor visual não preserva ao regenerar o
// Markdown após uma edição: nota de rodapé vira link/texto
// escapado, entidade HTML nomeada vira texto literal, subscrito
// com ~ único vira tachado e imagem dentro de link perde o link
// (a imagem em si é preservada). O formulário avisa antes da
// edição; no modo Markdown o conteúdo continua exato. Código em
// linha e bloco de código são ignorados, pois neles nada é
// convertido.
function detectarConstrucoesSemSuporteVisual(
  conteudoMarkdown: string,
): string[] {
  const semCodigo = conteudoMarkdown
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/~~~[\s\S]*?(?:~~~|$)/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
  const construcoes: string[] = []
  if (/\[\^[^\]\s][^\]]*\]/.test(semCodigo)) {
    construcoes.push('nota de rodapé')
  }
  const entidades = semCodigo.matchAll(/&([a-zA-Z][a-zA-Z0-9]+);/g)
  for (const entidade of entidades) {
    // &amp;, &lt;, &gt; e &quot; regeneram equivalentes.
    if (!['amp', 'lt', 'gt', 'quot'].includes(entidade[1])) {
      construcoes.push('entidade HTML (como &copy;)')
      break
    }
  }
  if (/(^|[^~])~([^~\s]+)~(?![~])/.test(semCodigo)) {
    construcoes.push('subscrito com ~ (como H~2~O)')
  }
  if (/\[\s*!\[[\s\S]*?\]\s*(?:\([^)]*\)|\[[^\]]*\])\s*\]\s*(?:\(|\[)/.test(semCodigo)) {
    construcoes.push('imagem dentro de link')
  }
  return construcoes
}
interface FieldErrors {
  titulo: string | null
  conteudoMarkdown: string | null
}

// Contagem em code points, como na API; sem maxLength HTML, que
// contaria unidades UTF-16. Título aparado e conteúdo só-espaços
// com a semântica de espaços do .NET, como na API.
function validate(titulo: string, conteudoMarkdown: string): FieldErrors {
  const tituloLength = [...trimDotNetWhitespace(titulo)].length
  const conteudoLength = [...conteudoMarkdown].length

  return {
    titulo:
      tituloLength < 2 || tituloLength > 150
        ? 'Informe o título da anotação, com no mínimo 2 e no máximo 150 caracteres.'
        : titulo.includes('\0')
          ? 'O título da anotação contém um caractere inválido.'
          : null,
    conteudoMarkdown:
      isDotNetWhitespaceOnly(conteudoMarkdown)
        ? 'Informe o conteúdo da anotação em Markdown; ele não pode ficar vazio nem conter apenas espaços.'
        : conteudoLength > 50000
          ? 'O conteúdo da anotação deve conter no máximo 50.000 caracteres.'
          : conteudoMarkdown.includes('\0')
            ? 'O conteúdo da anotação contém um caractere inválido.'
            : null,
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'Não foi possível salvar a anotação. Tente novamente.'
}

export default function AnotacaoForm(props: AnotacaoFormProps) {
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
  const [conteudoMarkdown, setConteudoMarkdown] = useState(() =>
    mode === 'edit' ? props.initialValue.conteudoMarkdown : '',
  )
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({
    titulo: null,
    conteudoMarkdown: null,
  })
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [viewMode, setViewMode] = useState<'visual' | 'markdown'>('visual')
  const [conversionError, setConversionError] = useState(false)
  const submissionInProgressRef = useRef(false)

  // Rascunho: título comparado após trim (como no envio) e conteúdo
  // comparado exatamente, pois espaços e quebras são preservados.
  const initialTitulo = mode === 'edit' ? props.initialValue.titulo : ''
  const initialConteudo =
    mode === 'edit' ? props.initialValue.conteudoMarkdown : ''
  const dirty =
    trimDotNetWhitespace(titulo) !== trimDotNetWhitespace(initialTitulo) ||
    conteudoMarkdown !== initialConteudo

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

    const errors = validate(titulo, conteudoMarkdown)
    setFieldErrors(errors)
    setError(null)
    if (errors.titulo || errors.conteudoMarkdown) return

    submissionInProgressRef.current = true
    setIsSubmitting(true)

    try {
      // Título aparado; Markdown exatamente como digitado.
      await onSubmit({ titulo: trimDotNetWhitespace(titulo), conteudoMarkdown })
    } catch (submitError: unknown) {
      setError(getErrorMessage(submitError))
    } finally {
      submissionInProgressRef.current = false
      setIsSubmitting(false)
    }
  }

  return (
    <section
      className="panel study-notebooks-form"
      aria-labelledby="study-notebooks-note-form-title"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">ANOTAÇÕES DA SEÇÃO</p>
          <h3 id="study-notebooks-note-form-title">
            {mode === 'create' ? 'Cadastrar nova anotação' : 'Editar anotação'}
          </h3>
          <p className="panel-description">
            {mode === 'create'
              ? 'Informe o título e o conteúdo da nova anotação.'
              : 'Atualize o título e o conteúdo da anotação.'}
          </p>
        </div>
      </div>

      <form
        aria-label={
          mode === 'create'
            ? 'Formulário de cadastro de anotação'
            : 'Formulário de edição de anotação'
        }
        onSubmit={handleSubmit}
        noValidate
      >
        <fieldset disabled={controlsDisabled} className="border-0 p-0 m-0">
          <legend className="visually-hidden">Dados da anotação</legend>
          <div className="form-field">
            <label className="form-label" htmlFor="study-notebooks-note-title">
              Título da anotação
            </label>
            <input
              id="study-notebooks-note-title"
              name="titulo"
              className={`form-control ${fieldErrors.titulo ? 'is-invalid' : ''}`}
              type="text"
              value={titulo}
              required
              autoFocus
              aria-invalid={Boolean(fieldErrors.titulo)}
              aria-describedby={
                fieldErrors.titulo
                  ? 'study-notebooks-note-title-error'
                  : 'study-notebooks-note-title-hint'
              }
              onChange={(event) => {
                setTitulo(event.target.value)
                setFieldErrors((previous) => ({
                  ...previous,
                  titulo: null,
                }))
                setError(null)
              }}
            />
            {fieldErrors.titulo ? (
              <span
                id="study-notebooks-note-title-error"
                className="form-error"
                role="alert"
              >
                {fieldErrors.titulo}
              </span>
            ) : (
              <span
                id="study-notebooks-note-title-hint"
                className="study-notebooks-hint"
              >
                {[...trimDotNetWhitespace(titulo)].length} de 150 caracteres
              </span>
            )}
          </div>

          <div className="form-field">
            <label
              className="form-label"
              htmlFor="study-notebooks-note-content"
            >
              Conteúdo em Markdown
            </label>
            <div
              className="study-notebooks-markdown-toggle"
              role="group"
              aria-label="Modo de edição do conteúdo"
            >
              <button
                className="button button-secondary"
                type="button"
                aria-pressed={viewMode === 'visual'}
                aria-label="Editor visual do conteúdo"
                onClick={() => setViewMode('visual')}
              >
                Editor visual
              </button>
              <button
                className="button button-secondary"
                type="button"
                aria-pressed={viewMode === 'markdown'}
                aria-label="Editar Markdown diretamente"
                onClick={() => setViewMode('markdown')}
              >
                Markdown
              </button>
            </div>
            {viewMode === 'visual' &&
              detectarConstrucoesSemSuporteVisual(conteudoMarkdown)
                .length > 0 && (
                <p
                  className="study-notebooks-conversion-warning"
                  role="note"
                >
                  Este conteúdo usa{' '}
                  {detectarConstrucoesSemSuporteVisual(
                    conteudoMarkdown,
                  ).join(', ')}
                  , que o editor visual não preserva: editar aqui
                  altera essas construções no Markdown salvo. Para
                  mantê-las exatamente, edite no modo Markdown;
                  alternar de modo sem editar não altera nada.
                </p>
              )}
            {conversionError && (
              <p className="form-error" role="alert">
                Não foi possível converter o conteúdo para o editor
                visual. O Markdown original foi mantido e pode ser
                editado no modo Markdown.
              </p>
            )}
            <div hidden={viewMode !== 'visual'}>
              <AnotacaoEditorVisual
                conteudoMarkdown={conteudoMarkdown}
                active={viewMode === 'visual'}
                disabled={controlsDisabled}
                onChange={(markdown) => {
                  setConteudoMarkdown(markdown)
                  setFieldErrors((previous) => ({
                    ...previous,
                    conteudoMarkdown: null,
                  }))
                  setError(null)
                }}
                onConversionError={() => {
                  setConversionError(true)
                  setViewMode('markdown')
                }}
              />
            </div>
            <textarea
              hidden={viewMode !== 'markdown'}
              id="study-notebooks-note-content"
              name="conteudoMarkdown"
              className={`form-control study-notebooks-note-editor${
                fieldErrors.conteudoMarkdown ? ' is-invalid' : ''
              }`}
              value={conteudoMarkdown}
              required
              rows={14}
              spellCheck={false}
              aria-invalid={Boolean(fieldErrors.conteudoMarkdown)}
              aria-describedby={
                fieldErrors.conteudoMarkdown
                  ? 'study-notebooks-note-content-error'
                  : 'study-notebooks-note-content-hint'
              }
              onChange={(event) => {
                setConteudoMarkdown(event.target.value)
                setFieldErrors((previous) => ({
                  ...previous,
                  conteudoMarkdown: null,
                }))
                setError(null)
              }}
            />
            {fieldErrors.conteudoMarkdown ? (
              <span
                id="study-notebooks-note-content-error"
                className="form-error"
                role="alert"
              >
                {fieldErrors.conteudoMarkdown}
              </span>
            ) : (
              <span
                id="study-notebooks-note-content-hint"
                className="study-notebooks-hint"
              >
                {[...conteudoMarkdown].length} de 50.000 caracteres. O
                conteúdo é salvo em Markdown; alterne para Markdown
                para editar a sintaxe diretamente.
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
                  {mutationState.requested?.titulo ?? trimDotNetWhitespace(titulo)}”
                </p>
                <pre className="study-notebooks-note-content">
                  {mutationState.requested?.conteudoMarkdown ??
                    conteudoMarkdown}
                </pre>
                <p>
                  <strong>Dados atuais do servidor:</strong> “
                  {mutationState.current.titulo}”
                </p>
                <pre className="study-notebooks-note-content">
                  {mutationState.current.conteudoMarkdown}
                </pre>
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
              {anotacaoUncertainReloadWarning}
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
                  Encerrar acompanhamento e voltar às anotações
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
                ? 'Cadastrar nova anotação'
                : 'Salvar alterações'}
          </button>
        </div>
      </form>
    </section>
  )
}
