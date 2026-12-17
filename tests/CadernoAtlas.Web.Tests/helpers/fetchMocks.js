import { afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
export function getCurrentMondayIso() {
  const date = new Date(); date.setHours(0, 0, 0, 0); if (date.getDay() === 0) date.setDate(date.getDate() + 1)
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7)); const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}; const createdSessionFields = { duracaoRealMinutos: null, situacao: 0,
  inicioRealEm: null, concluidaEm: null, canceladaEm: null }; const demand = (id, titulo, extra = {}) => ({ id, titulo, descricao: null, tipo: 0,
  prazo: null, importancia: 2, esforcoEstimadoMinutos: 120, situacao: 0,
  criadoEm: '2026-10-01T10:00:00Z', ...extra }); const slot = (id, horaInicio, horaFim) => ({ id, data: getCurrentMondayIso(), horaInicio, horaFim })
const demandFixture = { demanda: { id: 1, titulo: 'Prova de Anatomia', tipo: 0,
    descricao: 'Revisar os sistemas do corpo humano', esforcoEstimadoMinutos: 120, importancia: 2 },
  faixaUrgencia: 'Até 3 dias', diasAtePrazo: 3, justificativa: 'Demanda prioritária para a semana.' }
export const studySessionFixture = { id: 1, titulo: 'Revisão de Biologia Celular',
  dataPlanejada: '2026-11-10', horaInicioPlanejada: '14:00:00', duracaoPlanejadaMinutos: 90,
  demandaAcademicaId: 1, tarefaDemandaId: null, observacoes: 'Foco na membrana plasmática',
  criadoEm: '2026-11-01T10:00:00Z', ...createdSessionFields }
export function buildPreview(inicioSemana) {
  return { inicioSemana, agora: '2026-10-18T10:00:00-03:00', propostaId: 'proposta-teste-123',
    alocacoes: [{ dataPlanejada: inicioSemana, horaInicio: '09:00:00',
      duracaoPlanejadaMinutos: 60, demandaAcademicaId: 1, tarefaDemandaId: null,
      titulo: 'Revisar anatomia' }],
    naoAlocadas: [{ demandaAcademicaId: 2, tarefaDemandaId: null, titulo: 'Preparar seminário',
      descricao: 'Revisar os conceitos que ainda faltam.', motivo: 2 }] }
}; const isSuccess = (status) => status >= 200 && status < 300
const json = (data, status = 200) => ({ ok: isSuccess(status), status, json: async () => data })
const respond = (resp) => json(resp.data, resp.status); const applyAndRespond = (resp, apply, applyOnError = false) => {
  if (isSuccess(resp.status) || applyOnError) apply(); return respond(resp)
}; const failure = (detail) => json({ detail }, 503); const notFound = (detail) => ({ status: 404, data: { detail } })
const deleteResponse = (exists, detail) => (exists ? { status: 204, data: null } : notFound(detail))
const networkError = () => { throw new TypeError('Failed to fetch') }
const queuedJson = (queued, title) => (typeof queued.status === 'number'
  ? json(queued.data ?? { title }, queued.status) : null); const byId = (obj, fn) => Object.fromEntries(
  Object.entries(obj).map(([id, value]) => [Number(id), fn(value)]))
const queuesById = (queues) => new Map(
  Object.entries(queues).map(([id, queue]) => [Number(id), [...queue]])); const takeQueued = (queue) => {
  const queued = queue?.shift(); if (queued?.error) throw queued.error; return queued
}; const counterNames = ['demandList', 'demandPost', 'allDemand', 'demandPut', 'preview',
  'availability', 'availabilityPost', 'confirmationPost', 'taskPost', 'taskPut', 'taskDelete',
  'studySessionPost', 'studySessionPut', 'studySessionDelete', 'studySessionTransition']
const transitionEffects = { iniciar: [1, 'inicioRealEm'], concluir: [2, 'concluidaEm'],
  cancelar: [3, 'canceladaEm'] }
export function setupFetch({
  availability = [slot(10, '09:00:00', '11:00:00')],
  availabilityPostResponse: availPost = { status: 201, data: slot(11, '10:00:00', '12:00:00') },
  availabilityPostPersistsOnError: availPersists,
  availabilityCreateGate: availCreateGate, availabilityGetGate: availGetGate,
  demandFailures, availabilityFailures, tasksByDemand = {}, taskResponseQueues = {},
  taskCreateResponses = [], taskCreateGate, taskUpdateResponse,
  taskDeleteResponse, taskDeleteGate,
  createResponse = { status: 201, data: demand(2, 'Trabalho de Fisiologia',
    { tipo: 1, esforcoEstimadoMinutos: 90, criadoEm: '2026-10-18T12:00:00Z' }) },
  createGate, updateResponse, updateFailures,
  postResponse = { status: 200, data: { sessoesCriadas: [{ id: 101 }] } },
  confirmationGate, allDemandReconcileFailures, studySessions = [studySessionFixture],
  studySessionDeleteResponse: sessDelete,
  studySessionCreateNetworkFailures: sessCreateFail,
  studySessionUpdateNetworkFailures: sessUpdateFail, studySessionUpdateGate: sessUpdateGate,
  studySessionDeleteNetworkFailures: sessDeleteFail,
  studySessionTransitionResponses: transitionResponses = {},
  studySessionTransitionNetworkFailures: transitionFailures = {},
  studySessionReconciliationDetails: reconcileDetails = {},
  studySessionDetailsQueues: detailsQueues = {}, studySessionListQueue: sessListQueue = [],
  studySessionTransitionGate: transitionGate,
  authMeResponse = { status: 200, data: { id: 'usuario-teste', email: 'teste@exemplo.com', nome: 'Usuário Teste' } },
  authCsrfResponse = { status: 200, data: { token: 'token-teste' } },
} = {}) {
  const server = { prioritized: [demandFixture], availability, sessions: studySessions,
    allDemands: [demand(1, 'Demanda gerenciada ativa',
        { descricao: 'Resumo para ficha de estudo', prazo: '2026-11-01' }),
      demand(3, 'Trabalho concluído', { tipo: 1, importancia: 1, esforcoEstimadoMinutos: null,
        situacao: 2, criadoEm: '2026-09-01T10:00:00Z' }),
      demand(4, 'Tarefa cancelada', { tipo: 4, prazo: '2026-12-01', importancia: 0,
        esforcoEstimadoMinutos: 30, situacao: 3, criadoEm: '2026-09-02T10:00:00Z' })],
    tasks: byId(tasksByDemand, (tasks) => [...tasks]) }; let createdDemand = false
  const counts = Object.fromEntries(counterNames.map((name) => [name, 0]))
  const failures = { demand: demandFailures, availability: availabilityFailures,
    allDemandReconcile: allDemandReconcileFailures, update: updateFailures,
    sessionCreate: sessCreateFail, sessionUpdate: sessUpdateFail,
    sessionDelete: sessDeleteFail, ...transitionFailures }
  const shouldFail = (key) => failures[key] > 0 && Boolean(failures[key]--); const counted = async (counter, gate, failKey) => {
    counts[counter]++; if (gate) await gate; if (failKey && shouldFail(failKey)) networkError()
  }; const taskCreateQueue = [...taskCreateResponses]; const taskCounts = new Map(); const taskQueues = queuesById(taskResponseQueues)
  const detailQueues = queuesById(detailsQueues); const listQueue = [...sessListQueue]
  const append = (collection, ...items) => { server[collection] = [...server[collection], ...items] }; const replaceById = (collection, id, data) => {
    server[collection] = server[collection].map((item) => (item.id === id ? data : item))
  }; const findSession = (id) => server.sessions.find((session) => session.id === id)
  const nextSessionId = () => Math.max(0, ...server.sessions.map((s) => s.id)) + 1; const fetchMock = vi.fn(async (input, init = {}) => {
    const path = String(input); const method = init.method ?? 'GET'; const body = () => JSON.parse(init.body)
    const rota = (m, p) => method === m && path === p
    if (rota('GET', '/api/auth/me')) return respond(authMeResponse)
    if (rota('GET', '/api/auth/csrf')) return respond(authCsrfResponse)
    const prefixo = (p, m) => path.startsWith(p) && (!m || method === m)
    if (rota('GET', '/api/demandas-academicas')) {
      counts.allDemand++
      if (counts.allDemand > 1 && shouldFail('allDemandReconcile')) {
        return failure('Falha temporária na lista completa.')
      }; return json(server.allDemands)
    }; if (path === '/api/demandas-academicas/priorizadas') {
      counts.demandList++
      if (shouldFail('demand')) return failure('Falha temporária')
      return json(createdDemand ? [...server.prioritized, { demanda: createResponse.data,
        faixaUrgencia: 'Até 7 dias', diasAtePrazo: null,
        justificativa: 'Nova demanda cadastrada.' }] : server.prioritized)
    }; if (prefixo('/api/disponibilidades-estudo?')) {
      counts.availability++
      if (shouldFail('availability')) return failure('Falha temporária ao carregar horários')
      if (availGetGate) await availGetGate; return json(server.availability)
    }; const taskRoute = path.match(/^\/api\/demandas-academicas\/(\d+)\/tarefas$/); if (taskRoute && method === 'GET') {
      const demandId = Number(taskRoute[1]); taskCounts.set(demandId, (taskCounts.get(demandId) ?? 0) + 1)
      const queued = takeQueued(taskQueues.get(demandId)); return queued ? respond(queued) : json(server.tasks[demandId] ?? [])
    }; if (taskRoute && method === 'POST') {
      const demandId = Number(taskRoute[1]); await counted('taskPost', taskCreateGate)
      const resp = taskCreateQueue.shift() ?? { status: 201, data: { ...body(),
        id: 20 + counts.taskPost, demandaAcademicaId: demandId,
        ordem: (server.tasks[demandId] ?? []).length, situacao: 0 } }; return applyAndRespond(resp, () => {
        server.tasks[demandId] = [...(server.tasks[demandId] ?? []), resp.data]
      })
    }; const taskItem = path.match(/^\/api\/demandas-academicas\/(\d+)\/tarefas\/(\d+)$/); if (taskItem && method === 'PUT') {
      const [demandId, taskId] = taskItem.slice(1).map(Number); counts.taskPut++
      const payload = body(); const atual = server.tasks[demandId] ?? []; const clampOrder = (value) =>
        Math.max(0, Math.min(Number(value) || 0, Math.max(0, atual.length - 1)))
      const resp = taskUpdateResponse ?? { status: 200, data: { ...payload, id: taskId,
        demandaAcademicaId: demandId, ordem: clampOrder(payload.ordem) } }; if (!isSuccess(resp.status)) return respond(resp)
      const targetOrder = clampOrder(resp.data?.ordem ?? payload.ordem)
      const updated = { ...atual.find((task) => task.id === taskId), ...payload,
        ...resp.data, id: taskId, demandaAcademicaId: demandId, ordem: targetOrder }
      const reordered = atual.filter((task) => task.id !== taskId); reordered.splice(targetOrder, 0, updated)
      server.tasks[demandId] = reordered.map((task, i) => ({ ...task, ordem: i })); return json(updated, resp.status)
    }; if (taskItem && method === 'DELETE') {
      const [demandId, taskId] = taskItem.slice(1).map(Number); await counted('taskDelete', taskDeleteGate)
      const atual = server.tasks[demandId] ?? []; const resp = taskDeleteResponse ??
        deleteResponse(atual.some((task) => task.id === taskId), 'Tarefa não encontrada.'); return applyAndRespond(resp, () => {
        server.tasks[demandId] = atual.filter((task) => task.id !== taskId)
      })
    }; if (rota('POST', '/api/disponibilidades-estudo')) {
      await counted('availabilityPost', availCreateGate)
      return applyAndRespond(availPost, () => append('availability', availPost.data), availPersists)
    }; if (rota('POST', '/api/demandas-academicas')) {
      await counted('demandPost', createGate); return applyAndRespond(createResponse, () => {
        createdDemand = true; append('allDemands', createResponse.data)
      })
    }; if (prefixo('/api/demandas-academicas/', 'PUT')) {
      counts.demandPut++
      if (shouldFail('update')) return failure('Falha temporária ao salvar a demanda.'); const id = Number(path.split('/').at(-1))
      const resp = updateResponse ?? { status: 200,
        data: { ...body(), id, criadoEm: '2026-10-01T10:00:00Z' } }; return applyAndRespond(resp, () => {
        replaceById('allDemands', id, resp.data); server.prioritized = server.prioritized.map((item) =>
          (item.demanda.id === id ? { ...item, demanda: resp.data } : item))
      })
    }; if (prefixo('/api/planejamento-semanal/previa?')) {
      counts.preview++
      return json(buildPreview(new URL(path, 'http://localhost').searchParams.get('inicioSemana')))
    }; if (rota('POST', '/api/planejamento-semanal/confirmar')) {
      await counted('confirmationPost', confirmationGate); return applyAndRespond(postResponse, () => {
        const createdIds = postResponse.data?.sessoesCriadas ?? []; const nextId = nextSessionId()
        append('sessions', ...body().alocacoes.map((allocation, index) => ({ ...allocation,
          horaInicioPlanejada: allocation.horaInicio,
          id: createdIds[index]?.id ?? nextId + index, ...createdSessionFields })))
      })
    }; if (prefixo('/api/sessoes-estudo')) {
      const transition = path.match(/^\/api\/sessoes-estudo\/(\d+)\/(iniciar|concluir|cancelar)$/); if (transition && method === 'POST') {
        const sessionId = Number(transition[1]); const key = `${sessionId}/${transition[2]}`
        await counted('studySessionTransition', transitionGate, key); const atual = findSession(sessionId)
        const [situacao, timestampField] = transitionEffects[transition[2]]
        const resp = transitionResponses[key] ?? { status: atual ? 200 : 404,
          data: atual ? { ...atual, situacao, [timestampField]: '2026-11-06T15:00:00Z',
            duracaoRealMinutos: transition[2] === 'iniciar' ? null : atual.duracaoRealMinutos ?? 0 } : { detail: 'Sessão não encontrada.' } }
        return applyAndRespond(resp, () => replaceById('sessions', sessionId, resp.data))
      }; if (method === 'POST') {
        await counted('studySessionPost', null, 'sessionCreate'); const resp = { status: 201, data: { ...body(), id: nextSessionId(),
          ...createdSessionFields, criadoEm: '2026-11-06T12:00:00Z' } }; append('sessions', resp.data); return respond(resp)
      }; const sessionId = Number(path.match(/^\/api\/sessoes-estudo\/(\d+)$/)?.[1]); if (method === 'PUT') {
        await counted('studySessionPut', sessUpdateGate, 'sessionUpdate'); const atual = findSession(sessionId)
        const resp = { status: atual ? 200 : 404,
          data: atual ? { ...atual, ...body() } : { detail: 'Sessão não encontrada.' } }
        return applyAndRespond(resp, () => replaceById('sessions', sessionId, resp.data))
      }; if (method === 'DELETE') {
        await counted('studySessionDelete', null, 'sessionDelete'); const atual = findSession(sessionId); const resp = sessDelete ??
          deleteResponse(atual, 'Sessão de estudo não encontrada.'); return applyAndRespond(resp, () => {
          if (atual) server.sessions = server.sessions.filter((s) => s.id !== sessionId)
        })
      }; if (!Number.isNaN(sessionId)) {
        const queued = takeQueued(detailQueues.get(sessionId)); if (queued) {
          const queuedResponse = queuedJson(queued, 'Sessão de estudo não encontrada.')
          if (queuedResponse) return queuedResponse
          replaceById('sessions', sessionId, queued); return json(queued)
        }; if (counts.studySessionTransition > 0 && reconcileDetails[sessionId]) {
          replaceById('sessions', sessionId, reconcileDetails[sessionId]); return json(reconcileDetails[sessionId])
        }; const detail = findSession(sessionId); return detail ? json(detail) : json({ title: 'Sessão de estudo não encontrada.' }, 404)
      }; const queued = takeQueued(listQueue); if (queued) {
        return queuedJson(queued, 'Falha temporária ao atualizar sessões.') ?? json(queued.data)
      }; const params = new URL(path, 'http://localhost').searchParams
      const [dataDe, dataAte, situacao] = ['dataDe', 'dataAte', 'situacao'].map((n) => params.get(n))
      const situacaoMap = { Planejada: 0, EmAndamento: 1, Concluida: 2, Cancelada: 3 }
      const target = situacaoMap[situacao] ?? Number(situacao); return json(server.sessions.filter((session) =>
        (!dataDe || session.dataPlanejada >= dataDe) &&
        (!dataAte || session.dataPlanejada <= dataAte) &&
        (!situacao || session.situacao === target)))
    }; return json({ title: 'Rota de teste não configurada.' }, 404)
  }); vi.stubGlobal('fetch', fetchMock); for (const name of counterNames) {
    fetchMock[`get${name[0].toUpperCase()}${name.slice(1)}Requests`] = () => counts[name]
  }; fetchMock.getTaskRequests = (demandId) => demandId === undefined
    ? [...taskCounts.values()].reduce((total, count) => total + count, 0) : taskCounts.get(demandId) ?? 0; return fetchMock
}
