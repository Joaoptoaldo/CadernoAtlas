import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useStudySessionsData } from '../../../src/CadernoAtlas.Web/src/features/study-sessions/useStudySessionsData'

afterEach(() => vi.useRealTimers())

const weekStart = new Date(2026, 10, 9) // segunda 2026-11-09 a domingo 2026-11-15
const session = (overrides = {}) => ({
  id: 1, titulo: 'Sessão', dataPlanejada: '2026-11-10', horaInicioPlanejada: '10:00:00',
  duracaoPlanejadaMinutos: 60, duracaoRealMinutos: null, situacao: 0,
  demandaAcademicaId: 1, tarefaDemandaId: null, concluidaEm: null, ...overrides, })
const renderData = (sessions) => renderHook(() => useStudySessionsData({
  sessionsState: { status: 'success', data: sessions, error: null }, weekStart, }))

describe('useStudySessionsData', () => {
  it('agrega só planejadas da semana (limites inclusos) e distribui por demanda', () => {
    const { result } = renderData([ session({ id: 1, dataPlanejada: '2026-11-09', duracaoPlanejadaMinutos: 90 }),
      session({ id: 2, dataPlanejada: '2026-11-15', duracaoPlanejadaMinutos: 30, demandaAcademicaId: null }),
      session({ id: 3, dataPlanejada: '2026-11-16', duracaoPlanejadaMinutos: 120 }),
      session({ id: 4, dataPlanejada: '2026-11-08', duracaoPlanejadaMinutos: 120 }),
      session({ id: 5, situacao: 2, duracaoPlanejadaMinutos: 120 }), ])
    expect(result.current.plannedCount).toBe(2)
    expect(result.current.totalPlannedMinutes).toBe(120)
    expect(result.current.distributionByDemand).toEqual([
      { demandId: 1, demandTitle: 'Demanda #1', count: 1, percentage: 50 },
      { demandId: null, demandTitle: 'Sem demanda', count: 1, percentage: 50 }, ])
    expect(result.current.upcomingSessions.map((s) => s.dataPlanejada)).toEqual(['2026-11-09', '2026-11-15'])
  })

  it('ordena, limita a cinco e escolhe a próxima ignorando horários passados', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-10T15:01:00-03:00'))
    const many = Array.from({ length: 6 }, (_, i) => session({
      id: i + 1, dataPlanejada: `2026-11-${10 + i}`, horaInicioPlanejada: '16:00:00', }))
    const { result } = renderData([ session({ id: 90, horaInicioPlanejada: '09:00:00' }),
      session({ id: 91, horaInicioPlanejada: '15:00:00' }), ...many, ])
    expect(result.current.upcomingSessions).toHaveLength(5)
    expect(result.current.nextSession?.id).toBe(1)
  })

  it('conta conclusões pela data efetiva no fuso de São Paulo', () => {
    const { result } = renderData([
      session({ id: 1, situacao: 2, concluidaEm: '2026-11-16T02:30:00Z' }), // 15/11 23:30 em SP
      session({ id: 2, dataPlanejada: '2026-11-16', situacao: 2, concluidaEm: '2026-11-15T23:59:59Z' }),
      session({ id: 3, situacao: 2, concluidaEm: null }),
      session({ id: 4, situacao: 2, concluidaEm: '2026-11-16T03:00:00Z' }), // 16/11 00:00 em SP
    ])
    expect(result.current.completedThisWeek).toBe(2)
  })

  it('atualiza nextSession com o relógio e limpa o intervalo ao desmontar', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-10T15:01:00-03:00'))
    const clearSpy = vi.spyOn(global, 'clearInterval')
    const { result, unmount } = renderData([ session({ id: 1, horaInicioPlanejada: '15:00:00' }),
      session({ id: 2, horaInicioPlanejada: '16:00:00' }), ])
    expect(result.current.nextSession?.id).toBe(2)
    act(() => { vi.advanceTimersByTime(60 * 60 * 1000) })
    expect(result.current.nextSession).toBeNull()
    unmount()
    expect(clearSpy).toHaveBeenCalled()
  })
})
