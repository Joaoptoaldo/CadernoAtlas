import { useEffect, useRef, type ReactNode } from 'react'
import AppLayout from './AppLayout'
import ContestDiscoveryPage from '../pages/ContestDiscoveryPage'
import DashboardPage from '../pages/DashboardPage'
import DemandsPage from '../pages/DemandsPage'
import PlanningPage from '../pages/PlanningPage'
import StudySessionsPage from '../pages/StudySessionsPage'
import { useAppController } from './useAppController'
import ContestManagementPage from '../pages/ContestManagementPage'
import CadernosPage from '../pages/CadernosPage'
import { useAuthSession } from '../features/auth/useAuthSession'
import ProcessingState from '../components/ui/ProcessingState'
import StatusMessage from '../components/ui/StatusMessage'

// Área protegida: só monta com a sessão confirmada (E4.2), para
// os hooks de dados não dispararem consultas antes da
// autenticação. O controlador vive aqui dentro pelo mesmo motivo.
function AreaAutenticada() {
  const controller = useAppController()

  return (
    <AppLayout {...controller.navigation}>
      <PlanningPage {...controller.planningPage} />
      <DemandsPage {...controller.demandsPage} />
      <ContestDiscoveryPage active={controller.navigation.activeSection === 'contest-discovery'} />
      <ContestManagementPage active={controller.navigation.activeSection === 'contest-management'}/>
      <CadernosPage active={controller.navigation.activeSection === 'study-notebooks'} />
      {controller.navigation.activeSection === 'dashboard' && <DashboardPage {...controller.dashboardPage} />}
      {controller.navigation.activeSection === 'study-sessions' && <StudySessionsPage {...controller.studySessionsPage} />}
    </AppLayout>
  )
}

// Moldura das telas fora da área autenticada (carregando,
// anônimo e erro de abertura): título do documento próprio e
// foco no conteúdo ao entrar, nos padrões da Fase 4.
function TelaSessao({
  tituloDocumento,
  children,
}: {
  tituloDocumento: string
  children: ReactNode
}) {
  const mainRef = useRef<HTMLElement>(null)

  useEffect(() => {
    document.title = tituloDocumento
    mainRef.current?.focus()
  }, [tituloDocumento])

  return (
    <main ref={mainRef} className="main-area" tabIndex={-1}>
      <div className="page-content">
        <h1>CadernoAtlas</h1>
        {children}
      </div>
    </main>
  )
}

// Guarda por estado, sem roteador (D-E4-1): carregando e erro
// não montam páginas de dados; anônimo vê só a tela provisória
// até a tela de login da E4.3.
function App() {
  const { estado, tentarNovamente } = useAuthSession()

  if (estado.status === 'autenticado') {
    return <AreaAutenticada />
  }

  if (estado.status === 'carregando') {
    return (
      <TelaSessao tituloDocumento="Carregando · CadernoAtlas">
        <ProcessingState
          message="Verificando a sua sessão..."
          isActive
        />
      </TelaSessao>
    )
  }

  if (estado.status === 'erro') {
    return (
      <TelaSessao tituloDocumento="Erro ao abrir · CadernoAtlas">
        <StatusMessage
          title="Não foi possível abrir o CadernoAtlas"
          description={estado.mensagem}
          onRetry={tentarNovamente}
        />
      </TelaSessao>
    )
  }

  return (
    <TelaSessao tituloDocumento="Entrar · CadernoAtlas">
      {estado.avisoSessaoExpirada && (
        <StatusMessage
          title="Sua sessão expirou. Entre novamente."
          description="A sessão anterior não é mais válida."
          variant="warning"
        />
      )}
      <p>
        Você não está autenticado. A tela de login chega na
        próxima entrega; por enquanto, nenhuma página de dados é
        exibida sem sessão.
      </p>
    </TelaSessao>
  )
}

export default App
