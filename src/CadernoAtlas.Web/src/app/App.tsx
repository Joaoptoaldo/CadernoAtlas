import { useEffect, useRef, useState, type ReactNode } from 'react'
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
import LoginPage from '../features/auth/LoginPage'
import TrocarSenhaModal from '../features/auth/TrocarSenhaModal'
import type {
  TrocarSenhaResultado,
  Usuario,
} from '../features/auth/authTypes'
import ProcessingState from '../components/ui/ProcessingState'
import StatusMessage from '../components/ui/StatusMessage'

// Área protegida: só monta com a sessão confirmada (E4.2), para
// os hooks de dados não dispararem consultas antes da
// autenticação. O controlador vive aqui dentro pelo mesmo motivo.
function AreaAutenticada({
  usuario,
  onSair,
  onTrocarSenha,
}: {
  usuario: Usuario
  onSair: () => Promise<boolean>
  onTrocarSenha: (
    senhaAtual: string,
    senhaNova: string,
  ) => Promise<TrocarSenhaResultado>
}) {
  const controller = useAppController()
  const [trocarSenhaAberto, setTrocarSenhaAberto] = useState(false)
  const [saindo, setSaindo] = useState(false)
  const [erroSair, setErroSair] = useState(false)
  const saidaEmAndamentoRef = useRef(false)

  async function handleSair(): Promise<void> {
    if (saidaEmAndamentoRef.current) return
    saidaEmAndamentoRef.current = true
    setSaindo(true)
    setErroSair(false)
    try {
      const encerrou = await onSair()
      if (!encerrou) setErroSair(true)
    } finally {
      saidaEmAndamentoRef.current = false
      setSaindo(false)
    }
  }

  return (
    <>
    <AppLayout
      {...controller.navigation}
      usuario={usuario}
      onTrocarSenha={() => setTrocarSenhaAberto(true)}
      onSair={() => void handleSair()}
      saindo={saindo}
      erroSair={erroSair}
    >
      <PlanningPage {...controller.planningPage} />
      <DemandsPage {...controller.demandsPage} />
      <ContestDiscoveryPage active={controller.navigation.activeSection === 'contest-discovery'} />
      <ContestManagementPage active={controller.navigation.activeSection === 'contest-management'}/>
      <CadernosPage active={controller.navigation.activeSection === 'study-notebooks'} />
      {controller.navigation.activeSection === 'dashboard' && <DashboardPage {...controller.dashboardPage} />}
      {controller.navigation.activeSection === 'study-sessions' && <StudySessionsPage {...controller.studySessionsPage} />}
    </AppLayout>
    {trocarSenhaAberto && (
      <TrocarSenhaModal
        open
        onFechar={() => setTrocarSenhaAberto(false)}
        onTrocarSenha={onTrocarSenha}
      />
    )}
    </>
  )
}

// Moldura das telas fora da área autenticada (carregando,
// login e erro de abertura): título do documento próprio e
// foco no conteúdo ao entrar, nos padrões da Fase 4. No login
// o foco inicial é o campo de e-mail, então a moldura não
// disputa o foco.
function TelaSessao({
  tituloDocumento,
  focarConteudo = true,
  children,
}: {
  tituloDocumento: string
  focarConteudo?: boolean
  children: ReactNode
}) {
  const mainRef = useRef<HTMLElement>(null)

  useEffect(() => {
    document.title = tituloDocumento
    if (focarConteudo) mainRef.current?.focus()
  }, [tituloDocumento, focarConteudo])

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
// não montam páginas de dados; anônimo vê só a tela de login.
function App() {
  const { estado, tentarNovamente, entrar, sair, trocarSenha } =
    useAuthSession()

  if (estado.status === 'autenticado') {
    return (
      <AreaAutenticada
        usuario={estado.usuario}
        onSair={sair}
        onTrocarSenha={trocarSenha}
      />
    )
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
    <TelaSessao tituloDocumento="Entrar · CadernoAtlas" focarConteudo={false}>
      <LoginPage
        avisoSessaoExpirada={estado.avisoSessaoExpirada}
        onEntrar={entrar}
      />
    </TelaSessao>
  )
}

export default App
