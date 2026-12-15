import { useEffect, useRef, useState } from 'react'
import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
} from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Paragraph from '@tiptap/extension-paragraph'
import Image from '@tiptap/extension-image'
import { TableKit } from '@tiptap/extension-table'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { Markdown } from '@tiptap/markdown'
import { EditorState } from '@tiptap/pm/state'

// Editor visual (Tiptap) da anotação. O Markdown continua sendo o
// formato persistido: o documento visual é convertido de/para
// Markdown com a extensão oficial @tiptap/markdown. O componente só
// emite onChange quando o usuário edita de fato; abrir ou alternar
// de modo não regenera o Markdown, preservando o original exato.
// HTML arbitrário não é executado: sem extensão de HTML irrestrito,
// o conteúdo é interpretado como Markdown/documento. Imagens em
// Markdown são nós inline e são preservadas (alt, título e posição
// no texto, inclusive sozinhas no parágrafo ou no fim do
// documento); imagem dentro de link perde o link ao regenerar, e
// o formulário avisa antes da edição. Uma URL com protocolo
// perigoso continua no Markdown, mas não é renderizada no editor.

// O parseMarkdown padrão do parágrafo desembrulha uma imagem
// sozinha, esperando imagem em bloco. Com imagem inline isso gera
// documento inválido (imagem fora de parágrafo, também no fim do
// documento, em citação e em lista) e editar lança erro. Aqui a
// imagem sozinha fica dentro do parágrafo; o marcador de
// parágrafo vazio (&nbsp;) mantém o comportamento padrão.
const AnotacaoParagraph = Paragraph.extend({
  parseMarkdown: (token, helpers) => {
    const tokens = token.tokens || []
    const content = helpers.parseInline(tokens)
    if (
      tokens.length === 1 &&
      tokens[0].type === 'text' &&
      (tokens[0].raw === '&nbsp;' ||
        tokens[0].text === '&nbsp;' ||
        tokens[0].raw === '\u00a0' ||
        tokens[0].text === '\u00a0') &&
      content.length === 1 &&
      content[0].type === 'text' &&
      (content[0].text === '&nbsp;' || content[0].text === '\u00a0')
    ) {
      return helpers.createNode('paragraph', undefined, [])
    }
    return helpers.createNode('paragraph', undefined, content)
  },
})

// O src só é renderizado com
// protocolo seguro ou caminho relativo; javascript:, vbscript: e
// data: (inclusive data:image, sem allowBase64) ficam fora do DOM,
// sem apagar a URL do Markdown regenerado.
const AnotacaoImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      src: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('src'),
        renderHTML: (attributes: Record<string, unknown>) => {
          const src =
            typeof attributes.src === 'string' ? attributes.src.trim() : ''
          const hasProtocol = /^[a-z][a-z0-9+.-]*:/i.test(src)
          const safeProtocol = /^(https?:|mailto:)/i.test(src)
          return src && (!hasProtocol || safeProtocol)
            ? { src: attributes.src }
            : {}
        },
      },
    }
  },
})

interface AnotacaoEditorVisualProps {
  conteudoMarkdown: string
  active: boolean
  disabled: boolean
  
  // Recuperação de falha de serialização pedida pelo formulário:
  // 'retry' tenta serializar o rascunho visual de novo; 'discard'
  // restaura o documento a partir do Markdown anterior.
  recoveryAction?: { type: 'retry' | 'discard'; token: number } | null
  onChange: (conteudoMarkdown: string) => void
  onConversionError: () => void
  onSerializationError?: () => void
  onSerializationRecovered?: () => void
}

function ToolbarButton({
  label,
  pressed,
  disabled,
  onAction,
  children,
}: {
  label: string
  pressed?: boolean
  disabled?: boolean
  onAction: () => void
  children: string
}) {
  return (
    <button
      className="button button-secondary study-notebooks-toolbar-button"
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      // Não roubar a seleção do editor ao usar a barra.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onAction}
    >
      {children}
    </button>
  )
}

export default function AnotacaoEditorVisual({
  conteudoMarkdown,
  active,
  disabled,
  recoveryAction,
  onChange,
  onConversionError,
  onSerializationError,
  onSerializationRecovered,
}: AnotacaoEditorVisualProps) {
  const onChangeRef = useRef(onChange)
  const onErrorRef = useRef(onConversionError)
  const onSerializationErrorRef = useRef(onSerializationError)
  const onSerializationRecoveredRef = useRef(onSerializationRecovered)
  useEffect(() => {
    onChangeRef.current = onChange
    onErrorRef.current = onConversionError
    onSerializationErrorRef.current = onSerializationError
    onSerializationRecoveredRef.current = onSerializationRecovered
  }, [
    onChange,
    onConversionError,
    onSerializationError,
    onSerializationRecovered,
  ])
  const [initialContent] = useState(conteudoMarkdown)

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false, autolink: true },
        paragraph: false,
      }),
      AnotacaoParagraph,
      AnotacaoImage.configure({ inline: true }),
      TableKit,
      TaskList,
      TaskItem.configure({ nested: true }),
      Markdown,
    ],
    content: initialContent,
    contentType: 'markdown',
    editable: !disabled,
    editorProps: {
      attributes: {
        class: 'study-notebooks-visual-editor-content',
        'aria-label': 'Editor visual do conteúdo da anotação',
        role: 'textbox',
        'aria-multiline': 'true',
      },
    },
    onUpdate: ({ editor: current, transaction }) => {
      // Transações sem mudança de documento (foco/seleção) não
      // regeneram o Markdown: abrir não marca rascunho.
      if (!transaction.docChanged) return
      try {
        onChangeRef.current(current.getMarkdown())
      } catch {
        // O rascunho continua no documento visual; quem chama
        // bloqueia o salvamento até recuperar, para não gravar o
        // conteúdo anterior nem descartar a edição em silêncio.
        // Sem o tratador específico, mantém o erro de conversão.
        if (onSerializationErrorRef.current) {
          onSerializationErrorRef.current()
        } else {
          onErrorRef.current()
        }
      }
    },
  })

  useEffect(() => {
    editor?.setEditable(!disabled)
  }, [editor, disabled])

  // Ao voltar ao modo visual, sincroniza com o Markdown editado no
  // textarea sem emitir onChange: alternar não marca rascunho nem
  // regenera o conteúdo. Sincronizar a cada mudança de prop
  // atropelaria a digitação no próprio editor visual.
  const wasActiveRef = useRef(active)
  useEffect(() => {
    const becameActive = active && !wasActiveRef.current
    wasActiveRef.current = active
    if (!editor || !becameActive) return
    try {
      if (editor.getMarkdown() !== conteudoMarkdown) {
        editor.commands.setContent(conteudoMarkdown, {
          contentType: 'markdown',
          emitUpdate: false,
        })
        // Fronteira de histórico: sincronizar o conteúdo editado no
        // modo Markdown não pode ser desfeito nem atravessado pelo
        // desfazer, que descartaria as edições dos dois modos e
        // emitiria o Markdown antigo. Recriar o estado com o mesmo
        // documento e plugins limpa desfazer/refazer.
        const { doc, schema, plugins } = editor.state
        editor.view.updateState(
          EditorState.create({ doc, schema, plugins }),
        )
      }
    } catch {
      onErrorRef.current()
    }
  }, [editor, active, conteudoMarkdown])

  // Recuperação de falha de serialização, sem requisição à API:
  // 'retry' serializa o rascunho visual atual; 'discard' restaura
  // o documento do Markdown anterior e limpa o histórico, como
  // na sincronização entre modos. Ao recuperar, o foco volta ao
  // editor: o botão acionado fica dentro do alerta do formulário,
  // que desmonta ao limpar o erro e derrubaria o foco para o
  // body (A3). Se a nova tentativa falhar, o alerta e o botão
  // continuam montados e o foco permanece no botão.
  const lastRecoveryTokenRef = useRef(0)
  useEffect(() => {
    if (!editor || !recoveryAction) return
    if (recoveryAction.token === lastRecoveryTokenRef.current) return
    lastRecoveryTokenRef.current = recoveryAction.token
    if (recoveryAction.type === 'retry') {
      let markdown: string
      try {
        markdown = editor.getMarkdown()
      } catch {
        onSerializationErrorRef.current?.()
        return
      }
      onChangeRef.current(markdown)
      onSerializationRecoveredRef.current?.()
      // Foco síncrono na view: commands.focus() agenda para o
      // próximo frame, depois de o alerta desmontar.
      editor.view.focus()
      return
    }
    try {
      editor.commands.setContent(conteudoMarkdown, {
        contentType: 'markdown',
        emitUpdate: false,
      })
      const { doc, schema, plugins } = editor.state
      editor.view.updateState(EditorState.create({ doc, schema, plugins }))
    } catch {
      onSerializationErrorRef.current?.()
      return
    }
    onSerializationRecoveredRef.current?.()
    editor.view.focus()
  }, [editor, recoveryAction, conteudoMarkdown])

  // A toolbar reflete cursor/seleção mesmo sem digitar: o seletor
  // re-renderiza só quando algum estado exibido muda.
  const toolbar = useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current
        ? {
            blockStyle: current.isActive('heading', { level: 1 })
              ? 'h1'
              : current.isActive('heading', { level: 2 })
                ? 'h2'
                : current.isActive('heading', { level: 3 })
                  ? 'h3'
                  : 'p',
            bold: current.isActive('bold'),
            italic: current.isActive('italic'),
            strike: current.isActive('strike'),
            bulletList: current.isActive('bulletList'),
            orderedList: current.isActive('orderedList'),
            taskList: current.isActive('taskList'),
            blockquote: current.isActive('blockquote'),
            code: current.isActive('code'),
            codeBlock: current.isActive('codeBlock'),
            link: current.isActive('link'),
            canUndo: current.can().undo(),
            canRedo: current.can().redo(),
          }
        : null,
  })

  if (!editor) return null

  const run = (action: (current: Editor) => void) => () => action(editor)

  return (
    <div className="study-notebooks-visual-editor">
      <div
        className="study-notebooks-toolbar"
        role="toolbar"
        aria-label="Formatação do conteúdo"
      >
        <label className="visually-hidden" htmlFor="study-notebooks-block-style">
          Estilo do parágrafo
        </label>
        <select
          id="study-notebooks-block-style"
          className="form-select study-notebooks-block-style"
          aria-label="Estilo do parágrafo"
          disabled={disabled}
          value={toolbar?.blockStyle ?? 'p'}
          onChange={(event) => {
            const value = event.target.value
            const chain = editor.chain().focus()
            if (value === 'p') chain.setParagraph().run()
            else
              chain
                .toggleHeading({
                  level: Number(value.slice(1)) as 1 | 2 | 3,
                })
                .run()
          }}
        >
          <option value="p">Parágrafo</option>
          <option value="h1">Título 1</option>
          <option value="h2">Título 2</option>
          <option value="h3">Título 3</option>
        </select>
        <ToolbarButton
          label="Negrito"
          pressed={toolbar?.bold ?? false}
          disabled={disabled}
          onAction={run((e) => e.chain().focus().toggleBold().run())}
        >
          B
        </ToolbarButton>
        <ToolbarButton
          label="Itálico"
          pressed={toolbar?.italic ?? false}
          disabled={disabled}
          onAction={run((e) => e.chain().focus().toggleItalic().run())}
        >
          I
        </ToolbarButton>
        <ToolbarButton
          label="Tachado"
          pressed={toolbar?.strike ?? false}
          disabled={disabled}
          onAction={run((e) => e.chain().focus().toggleStrike().run())}
        >
          S
        </ToolbarButton>
        <ToolbarButton
          label="Lista com marcadores"
          pressed={toolbar?.bulletList ?? false}
          disabled={disabled}
          onAction={run((e) => e.chain().focus().toggleBulletList().run())}
        >
          • Lista
        </ToolbarButton>
        <ToolbarButton
          label="Lista numerada"
          pressed={toolbar?.orderedList ?? false}
          disabled={disabled}
          onAction={run((e) => e.chain().focus().toggleOrderedList().run())}
        >
          1. Lista
        </ToolbarButton>
        <ToolbarButton
          label="Lista de tarefas"
          pressed={toolbar?.taskList ?? false}
          disabled={disabled}
          onAction={run((e) => e.chain().focus().toggleTaskList().run())}
        >
          ☑ Tarefas
        </ToolbarButton>
        <ToolbarButton
          label="Citação"
          pressed={toolbar?.blockquote ?? false}
          disabled={disabled}
          onAction={run((e) => e.chain().focus().toggleBlockquote().run())}
        >
          ❝
        </ToolbarButton>
        <ToolbarButton
          label="Código em linha"
          pressed={toolbar?.code ?? false}
          disabled={disabled}
          onAction={run((e) => e.chain().focus().toggleCode().run())}
        >
          {'</>'}
        </ToolbarButton>
        <ToolbarButton
          label="Bloco de código"
          pressed={toolbar?.codeBlock ?? false}
          disabled={disabled}
          onAction={run((e) => e.chain().focus().toggleCodeBlock().run())}
        >
          {'{ }'}
        </ToolbarButton>
        <ToolbarButton
          label="Inserir link"
          pressed={toolbar?.link ?? false}
          disabled={disabled}
          onAction={run((e) => {
            const previous = e.getAttributes('link').href as
              | string
              | undefined
            const url = window.prompt('Endereço do link', previous ?? '')
            if (url === null) return
            if (!url.trim()) {
              e.chain().focus().extendMarkRange('link').unsetLink().run()
              return
            }
            if (!/^(https?:\/\/|mailto:)/i.test(url.trim())) return
            e.chain()
              .focus()
              .extendMarkRange('link')
              .setLink({ href: url.trim() })
              .run()
          })}
        >
          Link
        </ToolbarButton>
        <ToolbarButton
          label="Inserir tabela"
          disabled={disabled}
          onAction={run((e) =>
            e
              .chain()
              .focus()
              .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
              .run(),
          )}
        >
          Tabela
        </ToolbarButton>
        <ToolbarButton
          label="Desfazer"
          disabled={disabled || !(toolbar?.canUndo ?? false)}
          onAction={run((e) => e.chain().focus().undo().run())}
        >
          ↩
        </ToolbarButton>
        <ToolbarButton
          label="Refazer"
          disabled={disabled || !(toolbar?.canRedo ?? false)}
          onAction={run((e) => e.chain().focus().redo().run())}
        >
          ↪
        </ToolbarButton>
      </div>
      <EditorContent editor={editor} />
    </div>
  )
}
