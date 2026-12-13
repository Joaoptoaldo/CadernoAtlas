import { afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

export function getCurrentMondayIso() {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  if (date.getDay() === 0) date.setDate(date.getDate() + 1)
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7))
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

const createdSessionFields = {
  duracaoRealMinutos: null, situacao: 0,
  inicioRealEm: null, concluidaEm: null, canceladaEm: null,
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
  demandaAcademicaId: 1, tarefaDemandaId: null,
  observacoes: 'Foco na membrana plasmática',
  criadoEm: '2026-11-01T10:00:00Z', ...createdSessionFields,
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

const isSuccess = (status) => status >= 200 && status < 300
const jsonResponse = (data, status = 200) => ({
  ok: isSuccess(status),
  status,
  json: async () => data,
})
// Resposta configurada { status, data }; a mutação só é aplicada em sucesso.
const respond = (response) => jsonResponse(response.data, response.status)
const applyAndRespond = (response, apply, applyOnError = false) => {
  if (isSuccess(response.status) || applyOnError) apply()
  return respond(response)
}
const temporaryFailure = (detail) => jsonResponse({ detail }, 503)
const networkError = () => { throw new TypeError('Failed to fetch') }
const queuesById = (queues) => new Map(
  Object.entries(queues).map(([id, queue]) => [Number(id), [...queue]]))
// Consome a próxima resposta da fila; erro enfileirado vira erro de transporte.
const takeQueued = (queue) => {
  const queued = queue?.shift()
  if (queued?.error) throw queued.error
  return queued
}
// Cada contador gera o getter get<Nome>Requests correspondente no fetchMock.
const counterNames = [
  'demandList', 'demandPost', 'allDemand', 'demandPut', 'preview',
  'availability', 'availabilityPost', 'confirmationPost',
  'taskPost', 'taskPut', 'taskDelete',
  'studySessionPost', 'studySessionPut', 'studySessionDelete',
  'studySessionTransition',
]
const transitionEffects = {
  iniciar: { situacao: 1, timestampField: 'inicioRealEm' },
  concluir: { situacao: 2, timestampField: 'concluidaEm' },
  cancelar: { situacao: 3, timestampField: 'canceladaEm' },
}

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
  taskCreateResponses = [],
  taskCreateGate,
  taskUpdateResponse = null,
  taskDeleteResponse = null,
  taskDeleteGate,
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
  updateFailures = 0,
  postResponse = { status: 200, data: { sessoesCriadas: [{ id: 101 }] } },
  confirmationGate,
  allDemandReconcileFailures = 0,
  studySessions = [studySessionFixture],
  studySessionDeleteResponse = null,
  studySessionCreateNetworkFailures = 0,
  studySessionUpdateNetworkFailures = 0,
  studySessionUpdateGate,
  studySessionDeleteNetworkFailures = 0,
  studySessionTransitionResponses = {},
  studySessionTransitionNetworkFailures = {},
  studySessionReconciliationDetails = {},
  studySessionDetailsQueues = {},
  studySessionListQueue = [],
  studySessionTransitionGate,
} = {}) {
  // Estado mutável do servidor mock; mutações substituem a coleção afetada.
  const server = {
    prioritizedDemands: [demandFixture],
    allDemands: [
      { id: 1, titulo: 'Demanda gerenciada ativa', descricao: 'Resumo para ficha de estudo', tipo: 0, prazo: '2026-11-01', importancia: 2, esforcoEstimadoMinutos: 120, situacao: 0, criadoEm: '2026-10-01T10:00:00Z' },
      { id: 3, titulo: 'Trabalho concluído', descricao: null, tipo: 1, prazo: null, importancia: 1, esforcoEstimadoMinutos: null, situacao: 2, criadoEm: '2026-09-01T10:00:00Z' },
      { id: 4, titulo: 'Tarefa cancelada', descricao: null, tipo: 4, prazo: '2026-12-01', importancia: 0, esforcoEstimadoMinutos: 30, situacao: 3, criadoEm: '2026-09-02T10:00:00Z' },
    ],
    availability,
    sessions: studySessions,
    tasksByDemand: Object.fromEntries(
      Object.entries(tasksByDemand).map(([id, tasks]) => [Number(id), [...tasks]]),
    ),
  }
  let createdDemand = false
  const counts = Object.fromEntries(counterNames.map((name) => [name, 0]))
  // Orçamento de falhas por rota; transições usam a chave '<id>/<transição>'.
  const failures = {
    demand: demandFailures,
    availability: availabilityFailures,
    allDemandReconcile: allDemandReconcileFailures,
    update: updateFailures,
    sessionCreate: studySessionCreateNetworkFailures,
    sessionUpdate: studySessionUpdateNetworkFailures,
    sessionDelete: studySessionDeleteNetworkFailures,
    ...studySessionTransitionNetworkFailures,
  }
  const shouldFail = (key) => failures[key] > 0 && Boolean(failures[key]--)
  const taskCreateQueue = [...taskCreateResponses]
  const taskRequestCounts = new Map()
  const taskQueues = queuesById(taskResponseQueues)
  const detailQueues = queuesById(studySessionDetailsQueues)
  const listQueue = [...studySessionListQueue]

  const append = (collection, ...items) => {
    server[collection] = [...server[collection], ...items]
  }
  const replaceById = (collection, id, data) => {
    server[collection] = server[collection].map((item) => (item.id === id ? data : item))
  }
  const findSession = (id) => server.sessions.find((session) => session.id === id)
  const nextSessionId = () =>
    Math.max(0, ...server.sessions.map((session) => session.id)) + 1

  const fetchMock = vi.fn(async (input, init = {}) => {
    const path = String(input)
    const method = init.method ?? 'GET'
    const body = () => JSON.parse(init.body)

    if (path === '/api/demandas-academicas' && method === 'GET') {
      counts.allDemand += 1
      if (counts.allDemand > 1 && shouldFail('allDemandReconcile')) {
        return temporaryFailure('Falha temporária na lista completa.')
      }
      return jsonResponse(server.allDemands)
    }

    if (path === '/api/demandas-academicas/priorizadas') {
      counts.demandList += 1
      if (shouldFail('demand')) return temporaryFailure('Falha temporária')
      return jsonResponse(createdDemand ? [...server.prioritizedDemands, {
        demanda: createResponse.data, faixaUrgencia: 'Até 7 dias',
        diasAtePrazo: null, justificativa: 'Nova demanda cadastrada.',
      }] : server.prioritizedDemands)
    }

    if (path.startsWith('/api/disponibilidades-estudo?')) {
      counts.availability += 1
      if (shouldFail('availability')) {
        return temporaryFailure('Falha temporária ao carregar horários')
      }
      if (availabilityGetGate) await availabilityGetGate
      return jsonResponse(server.availability)
    }

    const taskRoute = path.match(/^\/api\/demandas-academicas\/(\d+)\/tarefas$/)
    if (taskRoute && method === 'GET') {
      const demandId = Number(taskRoute[1])
      taskRequestCounts.set(demandId, (taskRequestCounts.get(demandId) ?? 0) + 1)
      const queued = takeQueued(taskQueues.get(demandId))
      if (queued) return respond(queued)
      return jsonResponse(server.tasksByDemand[demandId] ?? [])
    }

    if (taskRoute && method === 'POST') {
      const demandId = Number(taskRoute[1])
      counts.taskPost += 1
      if (taskCreateGate) await taskCreateGate
      const response = taskCreateQueue.shift() ?? {
        status: 201,
        data: {
          ...body(), id: 20 + counts.taskPost,
          demandaAcademicaId: demandId,
          ordem: (server.tasksByDemand[demandId] ?? []).length, situacao: 0,
        },
      }
      return applyAndRespond(response, () => {
        server.tasksByDemand[demandId] = [...(server.tasksByDemand[demandId] ?? []), response.data]
      })
    }

    const taskItemRoute = path.match(/^\/api\/demandas-academicas\/(\d+)\/tarefas\/(\d+)$/)
    if (taskItemRoute && method === 'PUT') {
      const demandId = Number(taskItemRoute[1])
      const taskId = Number(taskItemRoute[2])
      counts.taskPut += 1
      const payload = body()
      const existing = server.tasksByDemand[demandId] ?? []
      const clampOrder = (value) =>
        Math.max(0, Math.min(Number(value) || 0, Math.max(0, existing.length - 1)))
      const response = taskUpdateResponse ?? {
        status: 200,
        data: { ...payload, id: taskId, demandaAcademicaId: demandId, ordem: clampOrder(payload.ordem) },
      }
      if (isSuccess(response.status)) {
        const targetOrder = clampOrder(response.data?.ordem ?? payload.ordem)
        const updated = {
          ...existing.find((task) => task.id === taskId), ...payload,
          ...response.data, id: taskId, demandaAcademicaId: demandId,
          ordem: targetOrder,
        }
        const reordered = existing.filter((task) => task.id !== taskId)
        reordered.splice(targetOrder, 0, updated)
        server.tasksByDemand[demandId] = reordered.map((task, i) => ({ ...task, ordem: i }))
        return jsonResponse(updated, response.status)
      }
      return respond(response)
    }

    if (taskItemRoute && method === 'DELETE') {
      const demandId = Number(taskItemRoute[1])
      const taskId = Number(taskItemRoute[2])
      counts.taskDelete += 1
      if (taskDeleteGate) await taskDeleteGate
      const existing = server.tasksByDemand[demandId] ?? []
      const response = taskDeleteResponse ?? (existing.some((task) => task.id === taskId)
        ? { status: 204, data: null }
        : { status: 404, data: { detail: 'Tarefa não encontrada.' } })
      return applyAndRespond(response, () => {
        server.tasksByDemand[demandId] = existing.filter((task) => task.id !== taskId)
      })
    }

    if (path === '/api/disponibilidades-estudo' && method === 'POST') {
      counts.availabilityPost += 1
      if (availabilityCreateGate) await availabilityCreateGate
      return applyAndRespond(availabilityPostResponse,
        () => append('availability', availabilityPostResponse.data),
        availabilityPostPersistsOnError)
    }

    if (path === '/api/demandas-academicas' && method === 'POST') {
      counts.demandPost += 1
      if (createGate) await createGate
      return applyAndRespond(createResponse, () => {
        createdDemand = true
        append('allDemands', createResponse.data)
      })
    }

    if (path.startsWith('/api/demandas-academicas/') && method === 'PUT') {
      counts.demandPut += 1
      if (shouldFail('update')) {
        return temporaryFailure('Falha temporária ao salvar a demanda.')
      }
      const id = Number(path.split('/').at(-1))
      const response = updateResponse ?? {
        status: 200,
        data: { ...body(), id, criadoEm: '2026-10-01T10:00:00Z' },
      }
      return applyAndRespond(response, () => {
        replaceById('allDemands', id, response.data)
        server.prioritizedDemands = server.prioritizedDemands.map((item) =>
          (item.demanda.id === id ? { ...item, demanda: response.data } : item))
      })
    }

    if (path.startsWith('/api/planejamento-semanal/previa?')) {
      counts.preview += 1
      const inicioSemana = new URL(path, 'http://localhost').searchParams.get('inicioSemana')
      return jsonResponse(buildPreview(inicioSemana))
    }

    if (path === '/api/planejamento-semanal/confirmar' && method === 'POST') {
      counts.confirmationPost += 1
      if (confirmationGate) await confirmationGate
      return applyAndRespond(postResponse, () => {
        const createdIds = postResponse.data?.sessoesCriadas ?? []
        const nextId = nextSessionId()
        append('sessions', ...body().alocacoes.map((allocation, index) => ({
          ...allocation,
          horaInicioPlanejada: allocation.horaInicio,
          id: createdIds[index]?.id ?? nextId + index, ...createdSessionFields,
        })))
      })
    }

    if (path.startsWith('/api/sessoes-estudo')) {
      const transitionMatch = path.match(/^\/api\/sessoes-estudo\/(\d+)\/(iniciar|concluir|cancelar)$/)
      if (transitionMatch && method === 'POST') {
        const sessionId = Number(transitionMatch[1])
        const transition = transitionMatch[2]
        const key = `${sessionId}/${transition}`
        counts.studySessionTransition += 1
        if (studySessionTransitionGate) await studySessionTransitionGate
        if (shouldFail(key)) networkError()
        const existing = findSession(sessionId)
        const { situacao, timestampField } = transitionEffects[transition]
        const response = studySessionTransitionResponses[key] ?? {
          status: existing ? 200 : 404,
          data: existing ? {
            ...existing, situacao,
            [timestampField]: '2026-11-06T15:00:00Z',
            duracaoRealMinutos: transition === 'iniciar' ? null : existing.duracaoRealMinutos ?? 0,
          } : { detail: 'Sessão não encontrada.' },
        }
        return applyAndRespond(response, () => replaceById('sessions', sessionId, response.data))
      }

      if (method === 'POST') {
        counts.studySessionPost += 1
        if (shouldFail('sessionCreate')) networkError()
        const response = {
          status: 201,
          data: {
            ...body(), id: nextSessionId(), ...createdSessionFields,
            criadoEm: '2026-11-06T12:00:00Z',
          },
        }
        append('sessions', response.data)
        return respond(response)
      }

      const sessionId = Number(path.match(/^\/api\/sessoes-estudo\/(\d+)$/)?.[1])

      if (method === 'PUT') {
        counts.studySessionPut += 1
        if (studySessionUpdateGate) await studySessionUpdateGate
        if (shouldFail('sessionUpdate')) networkError()
        const existing = findSession(sessionId)
        const response = {
          status: existing ? 200 : 404,
          data: existing
            ? { ...existing, ...body() }
            : { detail: 'Sessão não encontrada.' },
        }
        return applyAndRespond(response, () => replaceById('sessions', sessionId, response.data))
      }

      if (method === 'DELETE') {
        counts.studySessionDelete += 1
        if (shouldFail('sessionDelete')) networkError()
        const existing = findSession(sessionId)
        const response = studySessionDeleteResponse ?? (existing
          ? { status: 204, data: null }
          : { status: 404, data: { detail: 'Sessão de estudo não encontrada.' } })
        return applyAndRespond(response, () => {
          if (existing) {
            server.sessions = server.sessions.filter((session) => session.id !== sessionId)
          }
        })
      }

      if (!Number.isNaN(sessionId)) {
        const queued = takeQueued(detailQueues.get(sessionId))
        if (queued) {
          if (typeof queued.status === 'number') {
            return jsonResponse(
              queued.data ?? { title: 'Sessão de estudo não encontrada.' }, queued.status)
          }
          replaceById('sessions', sessionId, queued)
          return jsonResponse(queued)
        }
        if (counts.studySessionTransition > 0 && studySessionReconciliationDetails[sessionId]) {
          const detail = studySessionReconciliationDetails[sessionId]
          replaceById('sessions', sessionId, detail)
          return jsonResponse(detail)
        }
        const detail = findSession(sessionId)
        return detail
          ? jsonResponse(detail)
          : jsonResponse({ title: 'Sessão de estudo não encontrada.' }, 404)
      }

      const url = new URL(path, 'http://localhost')
      const queued = takeQueued(listQueue)
      if (queued) {
        if (typeof queued.status === 'number') {
          return jsonResponse(
            queued.data ?? { title: 'Falha temporária ao atualizar sessões.' }, queued.status)
        }
        return jsonResponse(queued.data)
      }
      const dataDe = url.searchParams.get('dataDe')
      const dataAte = url.searchParams.get('dataAte')
      const situacao = url.searchParams.get('situacao')
      const situacaoMap = { Planejada: 0, EmAndamento: 1, Concluida: 2, Cancelada: 3 }
      const targetSituacao = situacaoMap[situacao] ?? Number(situacao)
      return jsonResponse(server.sessions.filter((session) =>
        (!dataDe || session.dataPlanejada >= dataDe) &&
        (!dataAte || session.dataPlanejada <= dataAte) &&
        (!situacao || session.situacao === targetSituacao)))
    }

    return jsonResponse({ title: 'Rota de teste não configurada.' }, 404)
  })

  vi.stubGlobal('fetch', fetchMock)
  for (const name of counterNames) {
    fetchMock[`get${name[0].toUpperCase()}${name.slice(1)}Requests`] = () => counts[name]
  }
  fetchMock.getTaskRequests = (demandId) => demandId === undefined
    ? [...taskRequestCounts.values()].reduce((total, count) => total + count, 0)
    : taskRequestCounts.get(demandId) ?? 0
  return fetchMock
}
