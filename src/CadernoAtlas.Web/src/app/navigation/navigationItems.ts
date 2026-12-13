export type NavigationSection =
  | 'planning'
  | 'dashboard'
  | 'demands'
  | 'study-sessions'
  | 'contest-discovery'
  | 'contest-management'
  | 'study-notebooks'

export interface NavigationItem {
  section: NavigationSection
  label: string
  ariaLabel: string
  icon: 'calendar' | 'calendarDays' | 'book' | 'clock' | 'search'
}

export const navigationItems: NavigationItem[] = [
  { section: 'planning', label: 'Planejamento semanal', ariaLabel: 'Planejamento semanal', icon: 'calendar' },
  { section: 'dashboard', label: 'Dashboard', ariaLabel: 'Dashboard', icon: 'calendarDays' },
  { section: 'demands', label: 'Demandas acadêmicas', ariaLabel: 'Demandas acadêmicas', icon: 'book' },
  { section: 'study-sessions', label: 'Sessões de estudo', ariaLabel: 'Sessões de estudo', icon: 'clock' },
  { section: 'contest-discovery', label: 'Descobrir concursos', ariaLabel: 'Descobrir concursos', icon: 'search' },
  { section: 'contest-management', label: 'Meus concursos', ariaLabel: 'Meus concursos', icon: 'book' },
  { section: 'study-notebooks', label: 'Cadernos de estudo', ariaLabel: 'Cadernos de estudo', icon: 'book' },
]
