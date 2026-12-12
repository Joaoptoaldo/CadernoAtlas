import { afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function toIsoDate(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export function getCurrentMondayIso() {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  if (date.getDay() === 0) date.setDate(date.getDate() + 1)
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7))
  return toIsoDate(date)
}

const demandFixture = {
  demanda: {
    id: 1, titulo: 'Prova de Anatomia', tipo: 0,
    descricao: 'Revisar os sistemas do corpo humano',
    esforcoEstimadoMinutos: 120, importancia: 2,
  },
  faixaUrgencia: 'Até 3 dias',
  diasAtePrazo: 3,
  justificativa: 'Demanda prioritária para a semana.',
}

export const studySessionFixture = {
  id: 1, titulo: 'Revisão de Biologia Celular', dataPlanejada: '2026-11-10',
  horaInicioPlanejada: '14:00:00', duracaoPlanejadaMinutos: 90,
  duracaoRealMinutos: null, situacao: 0, demandaAcademicaId: 1,
  tarefaDemandaId: null, observacoes: 'Foco na membrana plasmática',
  criadoEm: '2026-11-01T10:00:00Z', inicioRealEm: null, concluidaEm: null,
  canceladaEm: null,
}

export function buildPreview(inicioSemana) {
  return {
    inicioSemana,
    agora: '2026-10-18T10:00:00-03:00',
    propostaId: 'proposta-teste-123',
    alocacoes: [{
      dataPlanejada: inicioSemana, horaInicio: '09:00:00',
      duracaoPlanejadaMinutos: 60, demandaAcademicaId: 1,
      tarefaDemandaId: null, titulo: 'Revisar anatomia',
    }],
    naoAlocadas: [{
      demandaAcademicaId: 2, tarefaDemandaId: null,
      titulo: 'Preparar seminário',
      descricao: 'Revisar os conceitos que ainda faltam.', motivo: 2,
    }],
  }
}

const jsonResponse = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => data,
})
const isSuccess = (status) => status >= 200 && status < 300
const networkError = () => { throw new TypeError('Failed to fetch') }

// Mock de API compartilhado pelos testes de tela (App inteiro). Só expõe as
// opções que os testes atuais usam; rotas não configuradas retornam 404.
export function setupFetch({
  availability = [{
    id: 10, data: getCurrentMondayIso(), horaInicio: '09:00:00', horaFim: '11:00:00',
  }],
  availabilityPostResponse = {
    status: 201,
    data: { id: 11, data: getCurrentMondayIso(), horaInicio: '10:00:00', horaFim: '12:00:00' },
  },
  availabilityPostPersistsOnError = false,
  availabilityCreateGate,
  availabilityGetGate,
  demandFailures = 0,
  availabilityFailures = 0,
  tasksByDemand = {},
  taskResponseQueues = {},
  taskGates = {},
  taskCreateResponse = null,
  taskCreateResponses = [],
  taskCreateGate,
  taskCreateNetworkFailures = 0,
  taskUpdateResponse = null,
  taskUpdateGate,
  taskUpdateNetworkFailures = 0,
  taskDeleteResponse = null,
  taskDeleteGate,
  taskDeleteNetworkFailures = 0,
  createResponse = {
    status: 201,
    data: {
      id: 2, titulo: 'Trabalho de Fisiologia', descricao: null, tipo: 1,
      prazo: null, importancia: 2, esforcoEstimadoMinutos: 90, situacao: 0,
      criadoEm: '2026-10-18T12:00:00Z',
    },
  },
  createGate,
  updateResponse = null,
  updateGate,
  updateFailures = 0,
  postResponse = { status: 200, data: { sessoesCriadas: [{ id: 101 }] } },
  confirmationGate,
  previewOverrides = {},
  allDemandReconcileFailures = 0,
  studySessions = [studySessionFixture],
  studySessionDetails = {},
  studySessionFailures = 0,
  studySessionReconcileFailures = 0,
  studySessionDeleteResponse = null,
  studySessionCreateNetworkFailures = 0,
  studySessionUpdateNetworkFailures = 0,
  studySessionUpdateGate,
  studySessionDeleteNetworkFailures = 0,
  studySessionTransitionResponses = {},
  studySessionTransitionNetworkFailures = {},
  studySessionReconciliationDetails = {},
  studySessionDetailsQueues = {},
  studySessionListQueues = {},
  studySessionTransitionGate,
  studySessionDeleteResponses = {},
} = {}) {
  let currentDemands = [demandFixture]
  let currentAllDemands = [
    { id: 1, titulo: 'Demanda gerenciada ativa', descricao: 'Resumo para ficha de estudo', tipo: 0, prazo: '2026-11-01', importancia: 2, esforcoEstimadoMinutos: 120, situacao: 0, criadoEm: '2026-10-01T10:00:00Z' },
    { id: 3, titulo: 'Trabalho concluído', descricao: null, tipo: 1, prazo: null, importancia: 1, esforcoEstimadoMinutos: null, situacao: 2, criadoEm: '2026-09-01T10:00:00Z' },
    { id: 4, titulo: 'Tarefa cancelada', descricao: null, tipo: 4, prazo: '2026-12-01', importancia: 0, esforcoEstimadoMinutos: 30, situacao: 3, criadoEm: '2026-09-02T10:00:00Z' },
  ]
  let currentAvailability = availability
  let currentStudySessions = studySessions
  let createdDemand = false
  const counts = {
    demandList: 0, demandPost: 0, allDemand: 0, demandPut: 0, preview: 0,
    availability: 0, availabilityPost: 0, confirmationPost: 0,
    taskPost: 0, taskPut: 0, taskDelete: 0,
    sessionPost: 0, sessionPut: 0, sessionDelete: 0, sessionTransition: 0,
    sessionList: 0,
  }
  const failures = {
    demand: demandFailures,
    availability: availabilityFailures,
    allDemandReconcile: allDemandReconcileFailures,
    update: updateFailures,
    taskCreate: taskCreateNetworkFailures,
    taskUpdate: taskUpdateNetworkFailures,
    taskDelete: taskDeleteNetworkFailures,
    session: studySessionFailures,
    sessionReconcile: studySessionReconcileFailures,
    sessionCreate: studySessionCreateNetworkFailures,
    sessionUpdate: studySessionUpdateNetworkFailures,
    sessionDelete: studySessionDeleteNetworkFailures,
  }
  const transitionFailures = { ...studySessionTransitionNetworkFailures }
  const taskCreateQueue = [...taskCreateResponses]
  const taskRequestCounts = new Map()
  const currentTasksByDemand = Object.fromEntries(
    Object.entries(tasksByDemand).map(([id, tasks]) => [Number(id), [...tasks]]),
  )
  const taskQueues = new Map(Object.entries(taskResponseQueues).map(
    ([id, responses]) => [Number(id), [...responses]],
  ))
  const detailQueues = new Map(Object.entries(studySessionDetailsQueues).map(
    ([id, queue]) => [Number(id), [...queue]],
  ))
  const listQueues = new Map(
    Object.entries(studySessionListQueues).map(([key, queue]) => [key, [...queue]]),
  )

  const fetchMock = vi.fn(async (input, init = {}) => {
    const path = String(input)
    const method = init.method ?? 'GET'

    if (path === '/api/demandas-academicas' && method === 'GET') {
      counts.allDemand += 1
      if (failures.allDemandReconcile > 0 && counts.allDemand > 1) {
        failures.allDemandReconcile -= 1
        return jsonResponse({ detail: 'Falha temporária na lista completa.' }, 503)
      }
      return jsonResponse(currentAllDemands)
    }

    if (path === '/api/demandas-academicas/priorizadas') {
      counts.demandList += 1
      if (failures.demand > 0) { failures.demand -= 1; return jsonResponse({ detail: 'Falha temporária' }, 503) }
      return jsonResponse(createdDemand ? [...currentDemands, {
        demanda: createResponse.data, faixaUrgencia: 'Até 7 dias',
        diasAtePrazo: null, justificativa: 'Nova demanda cadastrada.',
      }] : currentDemands)
    }

    if (path.startsWith('/api/disponibilidades-estudo?')) {
      counts.availability += 1
      if (failures.availability > 0) { failures.availability -= 1; return jsonResponse({ detail: 'Falha temporária ao carregar horários' }, 503) }
      if (availabilityGetGate) await availabilityGetGate
      return jsonResponse(currentAvailability)
    }

    const taskRoute = path.match(/^\/api\/demandas-academicas\/(\d+)\/tarefas$/)
    if (taskRoute && method === 'GET') {
      const demandId = Number(taskRoute[1])
      taskRequestCounts.set(demandId, (taskRequestCounts.get(demandId) ?? 0) + 1)
      if (taskGates[demandId]) await taskGates[demandId]
      const queued = taskQueues.get(demandId)?.shift()
      if (queued?.error) throw queued.error
      if (queued) return jsonResponse(queued.data, queued.status)
      return jsonResponse(currentTasksByDemand[demandId] ?? [])
    }

    if (taskRoute && method === 'POST') {
      const demandId = Number(taskRoute[1])
      counts.taskPost += 1
      if (taskCreateGate) await taskCreateGate
      if (failures.taskCreate > 0) { failures.taskCreate -= 1; networkError() }
      const response = taskCreateQueue.shift() ?? taskCreateResponse ?? {
        status: 201,
        data: {
          ...JSON.parse(init.body), id: 20 + counts.taskPost,
          demandaAcademicaId: demandId,
          ordem: (currentTasksByDemand[demandId] ?? []).length, situacao: 0,
        },
      }
      if (isSuccess(response.status)) {
        currentTasksByDemand[demandId] = [...(currentTasksByDemand[demandId] ?? []), response.data]
      }
      return jsonResponse(response.data, response.status)
    }

    const taskItemRoute = path.match(/^\/api\/demandas-academicas\/(\d+)\/tarefas\/(\d+)$/)
    if (taskItemRoute && method === 'PUT') {
      const demandId = Number(taskItemRoute[1])
      const taskId = Number(taskItemRoute[2])
      counts.taskPut += 1
      if (taskUpdateGate) await taskUpdateGate
      if (failures.taskUpdate > 0) { failures.taskUpdate -= 1; networkError() }
      const body = JSON.parse(init.body)
      const existing = currentTasksByDemand[demandId] ?? []
      const clampOrder = (value) =>
        Math.max(0, Math.min(Number(value) || 0, Math.max(0, existing.length - 1)))
      const response = taskUpdateResponse ?? {
        status: 200,
        data: { ...body, id: taskId, demandaAcademicaId: demandId, ordem: clampOrder(body.ordem) },
      }
      if (isSuccess(response.status)) {
        const targetOrder = clampOrder(response.data?.ordem ?? body.ordem)
        const updated = {
          ...existing.find((task) => task.id === taskId), ...body,
          ...response.data, id: taskId, demandaAcademicaId: demandId,
          ordem: targetOrder,
        }
        const reordered = existing.filter((task) => task.id !== taskId)
        reordered.splice(targetOrder, 0, updated)
        currentTasksByDemand[demandId] = reordered.map((task, i) => ({ ...task, ordem: i }))
        return jsonResponse(updated, response.status)
      }
      return jsonResponse(response.data, response.status)
    }

    if (taskItemRoute && method === 'DELETE') {
      const demandId = Number(taskItemRoute[1])
      const taskId = Number(taskItemRoute[2])
      counts.taskDelete += 1
      if (taskDeleteGate) await taskDeleteGate
      if (failures.taskDelete > 0) { failures.taskDelete -= 1; networkError() }
      const existing = currentTasksByDemand[demandId] ?? []
      const response = taskDeleteResponse ?? (existing.some((task) => task.id === taskId)
        ? { status: 204, data: null }
        : { status: 404, data: { detail: 'Tarefa não encontrada.' } })
      if (isSuccess(response.status)) {
        currentTasksByDemand[demandId] = existing.filter((task) => task.id !== taskId)
      }
      return jsonResponse(response.data, response.status)
    }

    if (path === '/api/disponibilidades-estudo' && method === 'POST') {
      counts.availabilityPost += 1
      if (availabilityCreateGate) await availabilityCreateGate
      if (isSuccess(availabilityPostResponse.status) || availabilityPostPersistsOnError) {
        currentAvailability = [...currentAvailability, availabilityPostResponse.data]
      }
      return jsonResponse(availabilityPostResponse.data, availabilityPostResponse.status)
    }

    if (path === '/api/demandas-academicas' && method === 'POST') {
      counts.demandPost += 1
      if (createGate) await createGate
      if (isSuccess(createResponse.status)) {
        createdDemand = true
        currentAllDemands = [...currentAllDemands, createResponse.data]
      }
      return jsonResponse(createResponse.data, createResponse.status)
    }

    if (path.startsWith('/api/demandas-academicas/') && method === 'PUT') {
      counts.demandPut += 1
      if (updateGate) await updateGate
      if (failures.update > 0) {
        failures.update -= 1
        return jsonResponse({ detail: 'Falha temporária ao salvar a demanda.' }, 503)
      }
      const id = Number(path.split('/').at(-1))
      const response = updateResponse ?? {
        status: 200,
        data: { ...JSON.parse(init.body), id, criadoEm: '2026-10-01T10:00:00Z' },
      }
      if (isSuccess(response.status)) {
        currentAllDemands = currentAllDemands.map((d) => (d.id === id ? response.data : d))
        currentDemands = currentDemands.map((item) =>
          (item.demanda ?? item).id === id ? { ...item, demanda: response.data } : item)
      }
      return jsonResponse(response.data, response.status)
    }

    if (path.startsWith('/api/planejamento-semanal/previa?')) {
      counts.preview += 1
      const inicioSemana = new URL(path, 'http://localhost').searchParams.get('inicioSemana')
      return jsonResponse({ ...buildPreview(inicioSemana), ...previewOverrides })
    }

    if (path === '/api/planejamento-semanal/confirmar' && method === 'POST') {
      counts.confirmationPost += 1
      if (confirmationGate) await confirmationGate
      if (isSuccess(postResponse.status)) {
        const createdIds = postResponse.data?.sessoesCriadas ?? []
        const nextId = Math.max(0, ...currentStudySessions.map((s) => s.id)) + 1
        currentStudySessions = [
          ...currentStudySessions,
          ...JSON.parse(init.body).alocacoes.map((allocation, index) => ({
            ...allocation,
            horaInicioPlanejada: allocation.horaInicio,
            id: createdIds[index]?.id ?? nextId + index,
            duracaoRealMinutos: null, situacao: 0,
            inicioRealEm: null, concluidaEm: null, canceladaEm: null,
          })),
        ]
      }
      return jsonResponse(postResponse.data, postResponse.status)
    }

    if (path.startsWith('/api/sessoes-estudo')) {
      const transitionMatch = path.match(/^\/api\/sessoes-estudo\/(\d+)\/(iniciar|concluir|cancelar)$/)
      if (transitionMatch && method === 'POST') {
        const sessionId = Number(transitionMatch[1])
        const transition = transitionMatch[2]
        const key = `${sessionId}/${transition}`
        counts.sessionTransition += 1
        if (studySessionTransitionGate) await studySessionTransitionGate
        if (transitionFailures[key] > 0) { transitionFailures[key] -= 1; networkError() }
        const existing = currentStudySessions.find((s) => s.id === sessionId)
        const now = '2026-11-06T15:00:00Z'
        const response = studySessionTransitionResponses[key] ?? {
          status: existing ? 200 : 404,
          data: existing ? {
            ...existing,
            situacao: transition === 'iniciar' ? 1 : transition === 'concluir' ? 2 : 3,
            inicioRealEm: transition === 'iniciar' ? now : existing.inicioRealEm,
            concluidaEm: transition === 'concluir' ? now : existing.concluidaEm,
            canceladaEm: transition === 'cancelar' ? now : existing.canceladaEm,
            duracaoRealMinutos: transition === 'iniciar' ? null : existing.duracaoRealMinutos ?? 0,
          } : { detail: 'Sessão não encontrada.' },
        }
        if (isSuccess(response.status)) {
          currentStudySessions = currentStudySessions.map(
            (s) => (s.id === sessionId ? response.data : s))
        }
        return jsonResponse(response.data, response.status)
      }

      if (method === 'POST') {
        counts.sessionPost += 1
        if (failures.sessionCreate > 0) { failures.sessionCreate -= 1; networkError() }
        const response = {
          status: 201,
          data: {
            ...JSON.parse(init.body),
            id: Math.max(0, ...currentStudySessions.map((s) => s.id)) + 1,
            situacao: 0, duracaoRealMinutos: null,
            criadoEm: '2026-11-06T12:00:00Z',
            inicioRealEm: null, concluidaEm: null, canceladaEm: null,
          },
        }
        currentStudySessions = [...currentStudySessions, response.data]
        return jsonResponse(response.data, response.status)
      }

      const sessionId = Number(path.match(/^\/api\/sessoes-estudo\/(\d+)$/)?.[1])

      if (method === 'PUT') {
        counts.sessionPut += 1
        if (studySessionUpdateGate) await studySessionUpdateGate
        if (failures.sessionUpdate > 0) { failures.sessionUpdate -= 1; networkError() }
        const existing = currentStudySessions.find((s) => s.id === sessionId)
        const response = {
          status: existing ? 200 : 404,
          data: existing
            ? { ...existing, ...JSON.parse(init.body) }
            : { detail: 'Sessão não encontrada.' },
        }
        if (isSuccess(response.status)) {
          currentStudySessions = currentStudySessions.map(
            (s) => (s.id === sessionId ? response.data : s))
        }
        return jsonResponse(response.data, response.status)
      }

      if (method === 'DELETE') {
        counts.sessionDelete += 1
        const configured = studySessionDeleteResponses[sessionId]
        if (configured) {
          if (configured.error instanceof Error) throw configured.error
          if (isSuccess(configured.status)) {
            currentStudySessions = currentStudySessions.filter((s) => s.id !== sessionId)
          }
          return jsonResponse(configured.data, configured.status)
        }
        if (failures.sessionDelete > 0) { failures.sessionDelete -= 1; networkError() }
        const existing = currentStudySessions.find((s) => s.id === sessionId)
        const response = studySessionDeleteResponse ?? (existing
          ? { status: 204, data: null }
          : { status: 404, data: { detail: 'Sessão de estudo não encontrada.' } })
        if (isSuccess(response.status) && existing) {
          currentStudySessions = currentStudySessions.filter((s) => s.id !== sessionId)
        }
        return jsonResponse(response.data, response.status)
      }

      if (failures.session > 0) {
        failures.session -= 1
        return jsonResponse({ title: 'Falha temporária ao carregar sessões.' }, 500)
      }

      if (!Number.isNaN(sessionId)) {
        const queued = detailQueues.get(sessionId)?.shift()
        if (queued) {
          if (queued.error) throw queued.error
          if (typeof queued.status === 'number') {
            return jsonResponse(
              queued.data ?? { title: 'Sessão de estudo não encontrada.' }, queued.status)
          }
          currentStudySessions = currentStudySessions.map(
            (s) => (s.id === sessionId ? queued : s))
          return jsonResponse(queued)
        }
        if (counts.sessionTransition > 0 && studySessionReconciliationDetails[sessionId]) {
          const detail = studySessionReconciliationDetails[sessionId]
          currentStudySessions = currentStudySessions.map(
            (s) => (s.id === sessionId ? detail : s))
          return jsonResponse(detail)
        }
        const configured = studySessionDetails[sessionId]
        if (typeof configured?.status === 'number') {
          return jsonResponse(
            configured.data ?? { title: 'Sessão de estudo não encontrada.' }, configured.status)
        }
        const detail = configured ?? currentStudySessions.find((s) => s.id === sessionId)
        return detail
          ? jsonResponse(detail)
          : jsonResponse({ title: 'Sessão de estudo não encontrada.' }, 404)
      }

      const url = new URL(path, 'http://localhost')
      counts.sessionList += 1
      const queued = listQueues.get(url.pathname)?.shift()
      if (queued) {
        if (queued.error) throw queued.error
        if (typeof queued.status === 'number') {
          return jsonResponse(
            queued.data ?? { title: 'Falha temporária ao atualizar sessões.' }, queued.status)
        }
        return jsonResponse(queued.data)
      }
      if (failures.sessionReconcile > 0 && counts.sessionList > 1) {
        failures.sessionReconcile -= 1
        return jsonResponse({ title: 'Falha temporária ao atualizar sessões.' }, 503)
      }
      const dataDe = url.searchParams.get('dataDe')
      const dataAte = url.searchParams.get('dataAte')
      const situacao = url.searchParams.get('situacao')
      const situacaoMap = { Planejada: 0, EmAndamento: 1, Concluida: 2, Cancelada: 3 }
      let filtered = [...currentStudySessions]
      if (dataDe) filtered = filtered.filter((s) => s.dataPlanejada >= dataDe)
      if (dataAte) filtered = filtered.filter((s) => s.dataPlanejada <= dataAte)
      if (situacao) {
        const target = situacao in situacaoMap ? situacaoMap[situacao] : Number(situacao)
        filtered = filtered.filter((s) => s.situacao === target)
      }
      return jsonResponse(filtered)
    }

    return jsonResponse({ title: 'Rota de teste não configurada.' }, 404)
  })

  vi.stubGlobal('fetch', fetchMock)
  const getters = {
    getDemandListRequests: 'demandList', getDemandPostRequests: 'demandPost',
    getAllDemandRequests: 'allDemand', getDemandPutRequests: 'demandPut',
    getPreviewRequests: 'preview', getAvailabilityRequests: 'availability',
    getAvailabilityPostRequests: 'availabilityPost',
    getConfirmationPostRequests: 'confirmationPost',
    getTaskPostRequests: 'taskPost', getTaskPutRequests: 'taskPut',
    getTaskDeleteRequests: 'taskDelete',
    getStudySessionPostRequests: 'sessionPost',
    getStudySessionPutRequests: 'sessionPut',
    getStudySessionDeleteRequests: 'sessionDelete',
    getStudySessionTransitionRequests: 'sessionTransition',
    getStudySessionListRequests: 'sessionList',
  }
  for (const [name, key] of Object.entries(getters)) {
    fetchMock[name] = () => counts[key]
  }
  fetchMock.getTaskRequests = (demandId) => demandId === undefined
    ? [...taskRequestCounts.values()].reduce((total, count) => total + count, 0)
    : taskRequestCounts.get(demandId) ?? 0
  return fetchMock
}
