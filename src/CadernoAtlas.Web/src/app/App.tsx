import '../App.css'
import AppLayout from './AppLayout'
import ContestDiscoveryPage from '../pages/ContestDiscoveryPage'
import DashboardPage from '../pages/DashboardPage'
import DemandsPage from '../pages/DemandsPage'
import PlanningPage from '../pages/PlanningPage'
import StudySessionsPage from '../pages/StudySessionsPage'
import { useAppController } from './useAppController'
import ContestManagementPage from '../pages/ContestManagementPage'
import CadernosPage from '../pages/CadernosPage'

function App() {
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

export default App
