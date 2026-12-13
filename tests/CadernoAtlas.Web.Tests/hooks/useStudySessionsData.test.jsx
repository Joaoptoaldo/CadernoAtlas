import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useStudySessionsData } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionsData'

afterEach(() => vi.useRealTimers())
describe('useStudySessionsData', () => {
  it('agrega a semana (limites inclusos), conta conclusões em SP e escolhe a próxima', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-10T15:01:00-03:00'))
    const session = (overrides = {}) => ({ id: 1, titulo: 'Sessão', dataPlanejada: '2026-11-10',
      horaInicioPlanejada: '10:00:00', duracaoPlanejadaMinutos: 60, situacao: 0,
      concluidaEm: null, ...overrides })
    const { result } = renderHook(() => useStudySessionsData({
      sessionsState: { status: 'success', error: null, data: [
        session({ id: 1, dataPlanejada: '2026-11-09', duracaoPlanejadaMinutos: 90 }),
        session({ id: 2, dataPlanejada: '2026-11-15', duracaoPlanejadaMinutos: 30 }),
        session({ id: 3, dataPlanejada: '2026-11-16', duracaoPlanejadaMinutos: 120 }),
        session({ id: 4, dataPlanejada: '2026-11-08', duracaoPlanejadaMinutos: 120 }),
        session({ id: 5, situacao: 2, concluidaEm: '2026-11-16T02:30:00Z' }), // 15/11 23:30 em SP
        session({ id: 6, situacao: 2, concluidaEm: '2026-11-16T03:00:00Z' }), // 16/11 00:00 em SP
      ] },
      weekStart: new Date(2026, 10, 9), // seg 09/11 a dom 15/11
    }))
    expect(result.current.plannedCount).toBe(2)
    expect(result.current.totalPlannedMinutes).toBe(120)
    expect(result.current.completedThisWeek).toBe(1)
    expect(result.current.nextSession?.id).toBe(2) // a de 09/11 já passou
  })
})
