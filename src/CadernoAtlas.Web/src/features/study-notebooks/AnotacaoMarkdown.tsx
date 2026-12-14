import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

// Renderização formatada do Markdown da anotação. Sem rehype-raw:
// HTML arbitrário no conteúdo não é interpretado como HTML e a
// sanitização padrão de URLs do react-markdown remove protocolos
// perigosos (javascript:, data: fora de imagens, vbscript: etc.).
// O Markdown original continua sendo o dado salvo; isto é só leitura.
export default function AnotacaoMarkdown({
  conteudoMarkdown,
}: {
  conteudoMarkdown: string
}) {
  return (
    <div className="study-notebooks-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children, ...props }) => {
            const external = /^https?:\/\//i.test(href ?? '')
            return (
              <a
                {...props}
                href={href}
                {...(external
                  ? { target: '_blank', rel: 'noopener noreferrer' }
                  : {})}
              >
                {children}
              </a>
            )
          },
        }}
      >
        {conteudoMarkdown}
      </ReactMarkdown>
    </div>
  )
}
