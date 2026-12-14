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
// edição; no modo Markdown o conteúdo continua exato. HTML
// arbitrário também não é preservado e, nesse caso, a edição
// visual é bloqueada (detectarHtmlSemSuporteVisual), para nunca
// descartar o conteúdo silenciosamente. Código em linha, bloco
// cercado e bloco indentado são ignorados, pois neles nada é
// convertido.
// Bloco indentado só é código quando o Markdown o trata como
// código: no início do documento ou após linha em branco, fora de
// continuação de parágrafo, lista ou citação. Linha indentada em
// continuação é conteúdo comum (HTML ali seria descartado ao
// regenerar), então ela permanece para a detecção. Na dúvida, a
// linha permanece: bloquear sem necessidade não perde conteúdo.
function removerBlocosIndentados(texto: string): string {
  const linhas = texto.split('\n')
  let emCodigoIndentado = false
  let emContinuacaoListaCitacao = false
  let ultimoConteudo: string | null = null
  let houveLinhaEmBranco = true
  return linhas
    .map((linha) => {
      if (!linha.trim()) {
        houveLinhaEmBranco = true
        return linha
      }
      if (!/^(?: {4}|\t)/.test(linha)) {
        emCodigoIndentado = false
        emContinuacaoListaCitacao = false
        ultimoConteudo = linha
        houveLinhaEmBranco = false
        return linha
      }
      const contextoListaCitacao =
        emContinuacaoListaCitacao ||
        (ultimoConteudo !== null &&
          /^\s*(?:>|[-*+]\s|\d{1,9}[.)]\s)/.test(ultimoConteudo))
      const ehCodigo =
        emCodigoIndentado ||
        (!contextoListaCitacao &&
          (ultimoConteudo === null || houveLinhaEmBranco))
      houveLinhaEmBranco = false
      if (ehCodigo) {
        emCodigoIndentado = true
        ultimoConteudo = linha
        return ' '
      }
      emCodigoIndentado = false
      emContinuacaoListaCitacao = contextoListaCitacao
      ultimoConteudo = linha
      return linha
    })
    .join('\n')
}

function removerCodigoMarkdown(conteudoMarkdown: string): string {
  // Preserva as quebras de linha dos blocos cercados para a
  // detecção de bloco indentado enxergar o contexto das linhas.
  const semCercado = conteudoMarkdown
    .replace(/```[\s\S]*?(?:```|$)/g, (bloco) =>
      '\n'.repeat((bloco.match(/\n/g) ?? []).length),
    )
    .replace(/~~~[\s\S]*?(?:~~~|$)/g, (bloco) =>
      '\n'.repeat((bloco.match(/\n/g) ?? []).length),
    )
  return removerBlocosIndentados(semCercado).replace(
    /(`+)[\s\S]*?\1/g,
    ' ',
  )
}

function detectarConstrucoesSemSuporteVisual(
  conteudoMarkdown: string,
): string[] {
  const semCodigo = removerCodigoMarkdown(conteudoMarkdown)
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

// HTML inline ou em bloco fora de código, reconhecido pela forma
// lexical da construção (como no CommonMark), sem lista de nomes:
// tag de abertura, fechamento ou autocontida com qualquer nome
// (conhecido, desconhecido como <font>/<marquee>/<widget> ou
// personalizado com hífen), atributos com valores entre aspas
// (o valor pode conter >), comentários, declarações (<!DOCTYPE>,
// <![CDATA[) e instruções de processamento (<?xml ...?>).
// A gramática evita falsos positivos comuns: comparação (a < b,
// a<b && c>d), autolink (<https://...>, o : não fecha o nome da
// tag) e e-mail (<nome@exemplo.com>, o @ idem). Tag escapada com
// número ímpar de barras invertidas (\<div>) não conta; com
// número par (\\<div>) as barras se escapam e a tag conta.
// Construções com forma de tag em texto comum, como <T> ou
// List<String>, bloqueiam: na dúvida, preservar o conteúdo no
// modo Markdown é preferível a descartá-lo ao regenerar.
const NOME_TAG_HTML = /[A-Za-z][A-Za-z0-9-]*/y
const NOME_ATRIBUTO_HTML = /[A-Za-z_:][A-Za-z0-9_.:-]*/y
const VALOR_ATRIBUTO_SEM_ASPAS = /[^ \t\r\n"'=<>`]+/y
const ESPACOS_HTML = /[ \t\r\n]*/y

function consumir(
  padrao: RegExp,
  texto: string,
  posicao: number,
): number {
  padrao.lastIndex = posicao
  const encontrado = padrao.exec(texto)
  return encontrado ? padrao.lastIndex : posicao
}

// texto[inicio] é '<'. Retorna true se ali começa uma construção
// HTML válida; tag incompleta ou malformada é texto comum.
function ehConstrucaoHtml(texto: string, inicio: number): boolean {
  const seguinte = texto[inicio + 1]
  if (seguinte === '!') {
    // Comentário, CDATA ou declaração (<!DOCTYPE ...>): o início
    // já basta, mesmo sem fechamento, para não arriscar o conteúdo.
    return (
      texto.startsWith('<!--', inicio) ||
      /^<!\[CDATA\[/i.test(texto.slice(inicio)) ||
      /[A-Za-z]/.test(texto[inicio + 2] ?? '')
    )
  }
  if (seguinte === '?') {
    return /[A-Za-z_]/.test(texto[inicio + 2] ?? '')
  }
  let posicao = inicio + 1
  const fechamento = seguinte === '/'
  if (fechamento) posicao += 1
  const aposNome = consumir(NOME_TAG_HTML, texto, posicao)
  if (aposNome === posicao) return false
  posicao = aposNome
  if (fechamento) {
    posicao = consumir(ESPACOS_HTML, texto, posicao)
    return texto[posicao] === '>'
  }
  // Atributos: cada um precedido de espaço, com valor opcional
  // entre aspas simples/duplas ou sem aspas; depois, '>' ou '/>'.
  for (;;) {
    const aposEspacos = consumir(ESPACOS_HTML, texto, posicao)
    if (texto[aposEspacos] === '>') return true
    if (texto[aposEspacos] === '/' && texto[aposEspacos + 1] === '>') {
      return true
    }
    if (aposEspacos === posicao) return false
    const aposAtributo = consumir(NOME_ATRIBUTO_HTML, texto, aposEspacos)
    if (aposAtributo === aposEspacos) return false
    posicao = consumir(ESPACOS_HTML, texto, aposAtributo)
    if (texto[posicao] !== '=') continue
    posicao = consumir(ESPACOS_HTML, texto, posicao + 1)
    const aspas = texto[posicao]
    if (aspas === '"' || aspas === "'") {
      const fim = texto.indexOf(aspas, posicao + 1)
      if (fim === -1) return false
      posicao = fim + 1
    } else {
      const aposValor = consumir(VALOR_ATRIBUTO_SEM_ASPAS, texto, posicao)
      if (aposValor === posicao) return false
      posicao = aposValor
    }
  }
}

function detectarHtmlSemSuporteVisual(conteudoMarkdown: string): boolean {
  const semCodigo = removerCodigoMarkdown(conteudoMarkdown)
  for (let i = 0; i < semCodigo.length; i += 1) {
    if (semCodigo[i] !== '<') continue
    let barras = 0
    while (semCodigo[i - 1 - barras] === '\\') barras += 1
    if (barras % 2 === 1) continue
    if (ehConstrucaoHtml(semCodigo, i)) return true
  }
  return false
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
  // Falha ao serializar a edição visual para Markdown: o rascunho
  // continua no editor visual, mas o estado do formulário ainda
  // tem o conteúdo anterior. Salvar fica bloqueado até recuperar
  // (tentar serializar de novo) ou descartar a edição visual.
  const [serializationError, setSerializationError] = useState(false)
  const [recoveryAction, setRecoveryAction] = useState<{
    type: 'retry' | 'discard'
    token: number
  } | null>(null)
  const submissionInProgressRef = useRef(false)

  // Rascunho: título comparado após trim (como no envio) e conteúdo
  // comparado exatamente, pois espaços e quebras são preservados.
  const initialTitulo = mode === 'edit' ? props.initialValue.titulo : ''
  const initialConteudo =
    mode === 'edit' ? props.initialValue.conteudoMarkdown : ''
  const dirty =
    trimDotNetWhitespace(titulo) !== trimDotNetWhitespace(initialTitulo) ||
    conteudoMarkdown !== initialConteudo ||
    serializationError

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
  // HTML arbitrário não é preservado pelo editor visual: a edição
  // visual fica bloqueada e o conteúdo só é editado no modo
  // Markdown, onde o original é mantido exatamente. Salvar sem
  // tocar continua enviando o Markdown original.
  const htmlSemSuporte = detectarHtmlSemSuporteVisual(conteudoMarkdown)
  const effectiveViewMode = htmlSemSuporte ? 'markdown' : viewMode

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault()
    if (
      submissionInProgressRef.current ||
      controlsDisabled ||
      serializationError
    )
      return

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
              {effectiveViewMode === 'visual'
                ? 'Conteúdo da anotação'
                : 'Conteúdo em Markdown'}
            </label>
            <div
              className="study-notebooks-markdown-toggle"
              role="group"
              aria-label="Modo de edição do conteúdo"
            >
              <button
                className="button button-secondary"
                type="button"
                aria-pressed={effectiveViewMode === 'visual'}
                aria-label="Editor visual do conteúdo"
                disabled={htmlSemSuporte || serializationError}
                aria-describedby={
                  htmlSemSuporte
                    ? 'study-notebooks-html-warning'
                    : serializationError
                      ? 'study-notebooks-serialization-error'
                      : undefined
                }
                onClick={() => {
                  if (!serializationError) setViewMode('visual')
                }}
              >
                Editor visual
              </button>
              <button
                className="button button-secondary"
                type="button"
                aria-pressed={effectiveViewMode === 'markdown'}
                aria-label="Editar Markdown diretamente"
                disabled={serializationError}
                aria-describedby={
                  serializationError
                    ? 'study-notebooks-serialization-error'
                    : undefined
                }
                onClick={() => {
                  if (!serializationError) setViewMode('markdown')
                }}
              >
                Markdown
              </button>
            </div>
            {htmlSemSuporte && (
              <p
                id="study-notebooks-html-warning"
                className="study-notebooks-conversion-warning"
                role="note"
              >
                Este conteúdo usa HTML arbitrário, que o editor
                visual não preserva. Para não descartar esse
                conteúdo, a edição visual está bloqueada nesta
                anotação: edite no modo Markdown, onde o original
                é mantido exatamente.
              </p>
            )}
            {effectiveViewMode === 'visual' &&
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
            {serializationError && (
              <div
                id="study-notebooks-serialization-error"
                className="study-notebooks-uncertain"
                role="alert"
              >
                <strong>
                  Não foi possível converter a edição visual para
                  Markdown
                </strong>
                <p>
                  A última edição continua no editor visual, mas
                  ainda não foi incorporada ao conteúdo da anotação,
                  por isso salvar e trocar de modo estão bloqueados
                  para não gravar o conteúdo anterior nem descartar
                  o rascunho. Tente converter novamente ou descarte
                  a edição visual para voltar ao Markdown anterior,
                  que continua preservado. Cancelar também continua
                  possível.
                </p>
                <div className="study-notebooks-actions">
                  <button
                    className="button button-primary"
                    type="button"
                    onClick={() =>
                      setRecoveryAction((previous) => ({
                        type: 'retry',
                        token: (previous?.token ?? 0) + 1,
                      }))
                    }
                  >
                    Tentar converter novamente
                  </button>
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={() =>
                      setRecoveryAction((previous) => ({
                        type: 'discard',
                        token: (previous?.token ?? 0) + 1,
                      }))
                    }
                  >
                    Descartar edição visual
                  </button>
                </div>
              </div>
            )}
            <div hidden={effectiveViewMode !== 'visual'}>
              <AnotacaoEditorVisual
                conteudoMarkdown={conteudoMarkdown}
                active={effectiveViewMode === 'visual'}
                disabled={controlsDisabled || htmlSemSuporte}
                recoveryAction={recoveryAction}
                onChange={(markdown) => {
                  setConteudoMarkdown(markdown)
                  setSerializationError(false)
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
                onSerializationError={() => setSerializationError(true)}
                onSerializationRecovered={() =>
                  setSerializationError(false)
                }
              />
            </div>
            <textarea
              hidden={effectiveViewMode !== 'markdown'}
              id="study-notebooks-note-content"
              name="conteudoMarkdown"
              className={`form-control study-notebooks-note-editor${
                fieldErrors.conteudoMarkdown ? ' is-invalid' : ''
              }`}
              value={conteudoMarkdown}
              required
              rows={14}
              spellCheck={false}
              disabled={serializationError}
              aria-invalid={Boolean(fieldErrors.conteudoMarkdown)}
              aria-describedby={
                serializationError
                  ? 'study-notebooks-serialization-error'
                  : fieldErrors.conteudoMarkdown
                    ? 'study-notebooks-note-content-error'
                    : 'study-notebooks-note-content-hint'
              }
              onChange={(event) => {
                if (serializationError) return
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
            disabled={controlsDisabled || serializationError}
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
