import './AppLayout.css'
import { useEffect, useRef, type ReactNode } from 'react'
import Navigation from './navigation/Navigation'
import { navigationItems, type NavigationSection } from './navigation/navigationItems'

interface AppLayoutProps {
  activeSection: NavigationSection
  onNavigate: (section: NavigationSection) => void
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

export default function AppLayout({ activeSection, onNavigate, children }: AppLayoutProps) {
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

  return <div className="app-shell"><a className="skip-link" href="#planejamento">Pular para o conteúdo</a><Navigation activeSection={activeSection} onNavigate={onNavigate} /><main ref={mainRef} className="main-area" id="planejamento" tabIndex={-1}><header className="topbar"><span className="app-breadcrumb">{breadcrumbBySection[activeSection]}</span><div className="topbar-status"><span className="status-dot" aria-hidden="true" /> Dados da API</div></header><div className="page-content">{children}</div></main></div>
}
