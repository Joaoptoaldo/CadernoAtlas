import './AppLayout.css'
import { useEffect, useRef, type ReactNode } from 'react'
import Navigation from './navigation/Navigation'
import { navigationItems, type NavigationSection } from './navigation/navigationItems'
import type { Usuario } from '../features/auth/authTypes'
import StatusMessage from '../components/ui/StatusMessage'

interface AppLayoutProps {
  activeSection: NavigationSection
  onNavigate: (section: NavigationSection) => void
  usuario: Usuario
  onTrocarSenha: () => void
  onSair: () => void
  saindo: boolean
  erroSair: boolean
  children: ReactNode
}

const breadcrumbBySection: Record<NavigationSection, ReactNode> = {
  planning: <>Planejamento <span aria-hidden="true">/</span> Visão semanal</>,
  dashboard: <>Dashboard <span aria-hidden="true">/</span> Visão geral</>,
  demands: <>Demandas acadêmicas <span aria-hidden="true">/</span> Gestão</>,
  'study-sessions': <>Sessões de estudo <span aria-hidden="true">/</span> Consulta</>,
  'contest-discovery': <>Concursos <span aria-hidden="true">/</span> Descoberta</>,
  'contest-management': <>Concursos <span aria-hidden="true">/</span> Meus concursos</>,
  'study-notebooks': <>Cadernos de estudo <span aria-hidden="true">/</span> Gestão</>,
}

export default function AppLayout({ activeSection, onNavigate, usuario, onTrocarSenha, onSair, saindo, erroSair, children }: AppLayoutProps) {
  const mainRef = useRef<HTMLElement>(null)
  const firstRender = useRef(true)

  // Troca de seção: título do documento e foco no conteúdo, para o leitor de
  // tela anunciar a nova seção (inclusive quando o acionador desmonta).
  useEffect(() => {
    const label = navigationItems.find((item) => item.section === activeSection)?.label
    if (label) document.title = `${label} · CadernoAtlas`
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    mainRef.current?.focus()
  }, [activeSection])

  const identificacao = usuario.nome?.trim()
    ? `${usuario.nome} · ${usuario.email}`
    : usuario.email

  return (
    <div className="app-shell">
      <a className="skip-link" href="#planejamento">Pular para o conteúdo</a>
      <Navigation activeSection={activeSection} onNavigate={onNavigate} />
      <main ref={mainRef} className="main-area" id="planejamento" tabIndex={-1}>
        <header className="topbar">
          <span className="app-breadcrumb">{breadcrumbBySection[activeSection]}</span>
          <div className="topbar-actions">
            <div className="topbar-status">
              <span className="status-dot" aria-hidden="true" /> Dados da API
            </div>
            <span className="topbar-usuario">{identificacao}</span>
            <button
              type="button"
              className="button button-secondary topbar-sair"
              onClick={onTrocarSenha}
              disabled={saindo}
            >
              Trocar senha
            </button>
            <button
              type="button"
              className="button button-secondary topbar-sair"
              onClick={onSair}
              disabled={saindo}
            >
              {saindo ? 'Saindo...' : 'Sair'}
            </button>
          </div>
        </header>
        <div className="page-content">
          {erroSair && (
            <StatusMessage
              title="Não foi possível sair."
              description="A sua sessão foi mantida. Confira a conexão com a API e tente novamente."
            />
          )}
          {children}
        </div>
      </main>
    </div>
  )
}
