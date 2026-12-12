import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderApp } from '../helpers/renderApp.jsx'
import { setupFetch } from '../helpers/fetchMocks.js'

const btn = (name) => screen.getByRole('button', { name })
const click = (name) => fireEvent.click(btn(name))
const set = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const gate = () => { let release; const p = new Promise((r) => { release = r }); return [p, () => release()] }
const T = (id, titulo, extra = {}) => ({
  id, demandaAcademicaId: 1, titulo, descricao: null, ordem: 0, esforcoEstimadoMinutos: null, situacao: 0, ...extra,
})
const region = () => screen.getByRole('region', { name: 'Tarefas de Demanda gerenciada ativa' })
const headings = () => within(region()).getAllByRole('heading', { level: 4 }).map((h) => h.textContent)
const alert = async (text) => expect(await screen.findByRole('alert')).toHaveTextContent(text)
const noConfirm = () => expect(screen.queryByRole('button', { name: 'Confirmar planejamento' })).not.toBeInTheDocument()
async function preview() { click('Gerar prévia'); await screen.findByText('Revisar anatomia') }
async function openTasks() {
  click('Demandas acadêmicas'); await screen.findByText('Demanda gerenciada ativa'); click('Ver tarefas de Demanda gerenciada ativa')
}
async function newTask(titulo) {
  await openTasks(); click('Nova tarefa'); set('Título da tarefa', titulo); click('Salvar tarefa')
}
async function editTask(titulo = 'Alteração mantida') {
  await openTasks(); await screen.findByRole('heading', { name: 'Tarefa atual', level: 4 })
  fireEvent.click(screen.getAllByRole('button', { name: 'Editar tarefa' })[0]); set('Título da tarefa', titulo); click('Salvar tarefa')
}
const startDelete = (titulo) =>
  fireEvent.click(within(region()).getByRole('button', { name: `Excluir tarefa ${titulo}` }))

describe('Tarefas: cadastro', () => {
  it('valida sem chamar a API, depois cria com payload normalizado e limpa o formulário', async () => {
    const f = setupFetch(); renderApp(); await openTasks(); click('Nova tarefa')
    set('Título da tarefa', '  x '); fireEvent.submit(btn('Salvar tarefa').closest('form'))
    expect(await screen.findByText(/entre 2 e 150 caracteres/)).toBeInTheDocument()
    set('Título da tarefa', '  Ler capítulo  '); set('Descrição (opcional)', '  Fazer anotações  ')
    set('Esforço estimado em minutos (opcional)', '1.5'); fireEvent.submit(btn('Salvar tarefa').closest('form'))
    expect(await screen.findByText(/número inteiro maior que zero/)).toBeInTheDocument(); expect(f.getTaskPostRequests()).toBe(0)
    set('Esforço estimado em minutos (opcional)', '45'); click('Salvar tarefa')
    expect(await screen.findByRole('heading', { name: 'Ler capítulo', level: 4 })).toBeInTheDocument()
    const post = f.mock.calls.find(([u, o]) => o?.method === 'POST' && String(u).endsWith('/tarefas'))
    expect(post[0]).toBe('/api/demandas-academicas/1/tarefas')
    expect(JSON.parse(post[1].body)).toEqual({ titulo: 'Ler capítulo', descricao: 'Fazer anotações', esforcoEstimadoMinutos: 45 })
    expect([f.getTaskPostRequests(), f.getTaskRequests(1)]).toEqual([1, 2])
  })

  it('POST pendente bloqueia prévia, confirmação e atualização', async () => {
    const [taskCreateGate, release] = gate(); const f = setupFetch({ taskCreateGate }); renderApp()
    await preview(); await openTasks(); click('Nova tarefa'); set('Título da tarefa', 'Tarefa pendente'); click('Salvar tarefa')
    await waitFor(() => expect(f.getTaskPostRequests()).toBe(1)); fireEvent.submit(document.getElementById('create-task-form-1'))
    const counts = [f.getDemandListRequests(), f.getAllDemandRequests(), f.getAvailabilityRequests()]; click('Planejamento semanal')
    for (const name of ['Atualizar dados', 'Gerar prévia', 'Confirmar planejamento']) {
      const b = btn(name); expect(b).toBeDisabled(); b.disabled = false; fireEvent.click(b)
    }; expect([f.getDemandListRequests(), f.getAllDemandRequests(), f.getAvailabilityRequests()]).toEqual(counts)
    expect([f.getTaskPostRequests(), f.getPreviewRequests(), f.getConfirmationPostRequests()]).toEqual([1, 1, 0]); release()
    expect(await screen.findByText('Tarefa criada.')).toBeInTheDocument(); await waitFor(noConfirm)
    expect(btn('Gerar prévia')).toBeEnabled(); expect(f.getTaskPostRequests()).toBe(1)
  })

  it.each([
    [400, 'O título informado não é válido.'],
    [404, 'A demanda não foi encontrada ou não está mais disponível.'],
    [409, 'Reabra a demanda antes de adicionar novas tarefas.'],
  ])('erro definitivo HTTP %s preserva o campo; só 400 mantém a prévia', async (status, detail) => {
    const opts = status === 400
      ? { taskCreateResponses: [{ status, data: { detail } }, null] }
      : { taskCreateResponse: { status, data: { detail } } }
    const f = setupFetch(opts); renderApp(); await preview(); await newTask('Tarefa mantida')
    await alert(detail); expect(screen.getByLabelText('Título da tarefa')).toHaveValue('Tarefa mantida')
    expect(f.getTaskPostRequests()).toBe(1); click('Planejamento semanal')
    if (status === 400) {
      expect(btn('Confirmar planejamento')).toBeEnabled()
      click('Demandas acadêmicas'); set('Título da tarefa', 'Tarefa corrigida'); click('Salvar tarefa')
      expect(await screen.findByRole('heading', { name: 'Tarefa corrigida', level: 4 })).toBeInTheDocument()
      expect(f.getTaskPostRequests()).toBe(2)
    } else noConfirm()
  })

  it.each([
    ['rede', { taskCreateNetworkFailures: 1 }, false],
    ['HTTP 500', { taskCreateResponse: { status: 500, data: { detail: 'Falha temporária.' } } }, true],
    ['HTTP 408', { taskCreateResponse: { status: 408, data: { detail: 'Falha temporária.' } } }, true],
    ['HTTP 429', { taskCreateResponse: { status: 429, data: { detail: 'Falha temporária.' } } }, true],
  ])('resultado incerto (%s) exige consulta explícita sem repetir o POST', async (_n, opts, comPrevia) => {
    const f = setupFetch(opts); renderApp(); if (comPrevia) await preview()
    await newTask('Tarefa incerta'); await alert(/Não foi possível confirmar se a tarefa foi criada/)
    expect(btn('Salvar tarefa')).toBeDisabled(); expect(f.getTaskPostRequests()).toBe(1)
    if (comPrevia) { click('Planejamento semanal'); noConfirm(); click('Demandas acadêmicas') }
    click('Consultar tarefas antes de tentar novamente')
    expect(await screen.findByText(/Consulta concluída\. Revise a lista/)).toBeInTheDocument()
    expect(screen.getByText(/não garante que uma requisição anterior/)).toBeInTheDocument(); expect(btn('Salvar tarefa')).toBeEnabled()
    expect(f.getTaskPostRequests()).toBe(1)
  })

  it('POST confirmado com falha ao atualizar a lista não vira incerto nem repete (MutationSyncError)', async () => {
    const f = setupFetch({ taskResponseQueues: { 1: [null, { status: 503, data: { detail: 'Falha ao atualizar a lista.' } }] } })
    renderApp(); await newTask('POST confirmado'); await alert(/Tarefa criada, mas a lista não foi atualizada/)
    expect(screen.queryByText(/Não foi possível confirmar/)).not.toBeInTheDocument(); click('Tentar novamente')
    expect(await screen.findByRole('heading', { name: 'POST confirmado', level: 4 })).toBeInTheDocument()
    expect(f.getTaskPostRequests()).toBe(1)
  })
})

describe('Tarefas: edição e exclusão', () => {
  it('abre/cancela sem PUT, edita com DTO completo, reposiciona e invalida a prévia', async () => {
    const tasks = [
      T(7, 'Tarefa atual', { descricao: 'Descrição atual', esforcoEstimadoMinutos: 45, situacao: 1 }),
      T(8, 'Outra tarefa', { ordem: 1 }), T(9, 'Terceira tarefa', { ordem: 2 }),
    ]; const f = setupFetch({ tasksByDemand: { 1: tasks } }); renderApp()
    await preview(); await openTasks(); await screen.findByRole('heading', { name: 'Tarefa atual', level: 4 })
    fireEvent.click(screen.getAllByRole('button', { name: 'Editar tarefa' })[0])
    expect(screen.getByLabelText('Título da tarefa')).toHaveValue('Tarefa atual')
    expect(screen.getByLabelText('Posição da tarefa')).toHaveValue(1); expect(screen.getByLabelText('Situação da tarefa')).toHaveValue('1')
    click('Cancelar edição'); expect(f.getTaskPutRequests()).toBe(0)
    fireEvent.click(screen.getAllByRole('button', { name: 'Editar tarefa' })[0])
    set('Título da tarefa', 'Tarefa atualizada'); set('Descrição da tarefa', 'Detalhes novos')
    set('Posição da tarefa', '3'); set('Esforço estimado da tarefa em minutos', '90'); set('Situação da tarefa', '2')
    click('Salvar tarefa'); await waitFor(() => expect(headings()).toEqual(['Outra tarefa', 'Terceira tarefa', 'Tarefa atualizada']))
    expect(within(region()).getByText('Etapa 3')).toBeInTheDocument(); expect(within(region()).getByText('Concluída')).toBeInTheDocument()
    const put = f.mock.calls.find(([, o]) => o?.method === 'PUT'); expect(put[0]).toBe('/api/demandas-academicas/1/tarefas/7')
    expect(JSON.parse(put[1].body)).toEqual({
      titulo: 'Tarefa atualizada', descricao: 'Detalhes novos', ordem: 2, esforcoEstimadoMinutos: 90, situacao: 2,
    }); expect([f.getTaskPutRequests(), f.getTaskRequests(1)]).toEqual([1, 2])
    click('Planejamento semanal'); noConfirm()
  })

  it.each([
    [400, 'A situação informada não é válida.'],
    [404, 'A tarefa não foi encontrada.'],
  ])('PUT definitivo HTTP %s preserva o campo; só 400 mantém a prévia', async (status, detail) => {
    const f = setupFetch({
      tasksByDemand: { 1: [T(7, 'Tarefa atual', { esforcoEstimadoMinutos: 30 })] },
      taskUpdateResponse: { status, data: { detail } },
    }); renderApp(); await preview(); await editTask()
    await alert(detail); expect(screen.getByLabelText('Título da tarefa')).toHaveValue('Alteração mantida')
    expect(f.getTaskPutRequests()).toBe(1); click('Planejamento semanal')
    if (status === 400) expect(btn('Confirmar planejamento')).toBeEnabled()
    else noConfirm()
  })

  it.each([
    ['rede', { taskUpdateNetworkFailures: 1 }],
    ['HTTP 500', { taskUpdateResponse: { status: 500, data: { detail: 'Falha temporária.' } } }],
    ['HTTP 408', { taskUpdateResponse: { status: 408, data: { detail: 'Falha temporária.' } } }],
    ['HTTP 429', { taskUpdateResponse: { status: 429, data: { detail: 'Falha temporária.' } } }],
  ])('PUT incerto (%s) exige consulta sem repetir o PUT', async (_n, opts) => {
    const f = setupFetch({ tasksByDemand: { 1: [T(7, 'Tarefa atual')] }, ...opts }); renderApp(); await editTask('Tentativa incerta')
    await alert(/Não foi possível confirmar se a tarefa foi atualizada/); expect(btn('Salvar tarefa')).toBeDisabled()
    click('Consultar tarefas antes de tentar novamente'); await waitFor(() => expect(f.getTaskRequests(1)).toBe(2))
    expect(screen.queryByRole('button', { name: 'Salvar tarefa' })).not.toBeInTheDocument(); expect(f.getTaskPutRequests()).toBe(1)
  })


  it('cancelar exclusão não envia DELETE; confirmar exclui só a tarefa escolhida', async () => {
    const f = setupFetch({ tasksByDemand: { 1: [T(31, 'Tarefa a excluir'), T(32, 'Tarefa preservada', { ordem: 1 })] } })
    renderApp(); await openTasks(); await screen.findByRole('heading', { name: 'Tarefa a excluir', level: 4 })
    startDelete('Tarefa a excluir'); click('Cancelar'); expect(f.getTaskDeleteRequests()).toBe(0)
    startDelete('Tarefa a excluir'); click('Excluir'); await waitFor(() => expect(headings()).toEqual(['Tarefa preservada']))
    expect([f.getTaskDeleteRequests(), f.getTaskRequests(1)]).toEqual([1, 2])
  })

  it.each([
    ['rede', { taskDeleteNetworkFailures: 1 }],
    ['HTTP 503', { taskDeleteResponse: { status: 503, data: { detail: 'Falha temporária ao excluir.' } } }],
    ['HTTP 408', { taskDeleteResponse: { status: 408, data: { detail: 'Falha temporária ao excluir.' } } }],
    ['HTTP 429', { taskDeleteResponse: { status: 429, data: { detail: 'Falha temporária ao excluir.' } } }],
  ])('DELETE incerto (%s) exige consulta sem repetir o DELETE', async (_n, opts) => {
    const f = setupFetch({ tasksByDemand: { 1: [T(34, 'Tarefa incerta')] }, ...opts }); renderApp(); await openTasks()
    await screen.findByRole('heading', { name: 'Tarefa incerta', level: 4 }); startDelete('Tarefa incerta'); click('Excluir')
    await alert(/Não foi possível confirmar se a tarefa foi excluída/); click('Consultar tarefas antes de tentar novamente')
    await waitFor(() => expect(f.getTaskRequests(1)).toBe(2))
    expect(screen.getByRole('heading', { name: 'Tarefa incerta', level: 4 })).toBeInTheDocument()
    expect(within(region()).getByRole('button', { name: 'Excluir tarefa Tarefa incerta' })).toBeEnabled()
    expect(f.getTaskDeleteRequests()).toBe(1)
  })

  it.each([
    [404, 'Tarefa não encontrada.'],
    [409, 'Reabra a demanda antes de excluir a tarefa.'],
  ])('DELETE definitivo HTTP %s exige Atualizar lista, desabilita exclusão até reconciliar e não repete o DELETE', async (status, detail) => {
    const f = setupFetch({ tasksByDemand: { 1: [T(38, 'Tarefa definitiva')] }, taskDeleteResponse: { status, data: { detail } } })
    renderApp(); await openTasks(); await screen.findByRole('heading', { name: 'Tarefa definitiva', level: 4 })
    startDelete('Tarefa definitiva'); click('Excluir'); await alert(detail)
    expect(within(region()).getByRole('button', { name: 'Atualizar lista de tarefas' })).toBeInTheDocument()
    expect(within(region()).getByRole('button', { name: 'Excluir tarefa Tarefa definitiva' })).toBeDisabled()
    expect(f.getTaskDeleteRequests()).toBe(1)
    fireEvent.click(within(region()).getByRole('button', { name: 'Atualizar lista de tarefas' }))
    await waitFor(() => expect(f.getTaskRequests(1)).toBe(2))
    await waitFor(() => expect(within(region()).getByRole('button', { name: 'Excluir tarefa Tarefa definitiva' })).toBeEnabled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument(); expect(f.getTaskDeleteRequests()).toBe(1)
  })

  it('PUT pendente bloqueia o planejamento; libera após concluir', async () => {
    const [taskUpdateGate, release] = gate(); const f = setupFetch({ tasksByDemand: { 1: [T(7, 'Tarefa atual')] }, taskUpdateGate })
    renderApp(); await preview(); await editTask('Tarefa atualizada')
    await waitFor(() => expect(f.getTaskPutRequests()).toBe(1)); expect(btn('Salvando…')).toBeDisabled()
    const counts = [f.getDemandListRequests(), f.getAllDemandRequests(), f.getAvailabilityRequests()]; click('Planejamento semanal')
    for (const name of ['Atualizar dados', 'Gerar prévia', 'Confirmar planejamento']) {
      const b = btn(name); expect(b).toBeDisabled(); b.disabled = false; fireEvent.click(b)
    }; expect([f.getDemandListRequests(), f.getAllDemandRequests(), f.getAvailabilityRequests()]).toEqual(counts)
    expect([f.getTaskPutRequests(), f.getPreviewRequests(), f.getConfirmationPostRequests()]).toEqual([1, 1, 0]); release()
    click('Demandas acadêmicas'); expect(await screen.findByRole('heading', { name: 'Tarefa atualizada', level: 4 })).toBeInTheDocument()
    click('Planejamento semanal'); noConfirm(); expect(btn('Gerar prévia')).toBeEnabled(); expect(f.getTaskPutRequests()).toBe(1)
  })

  it('DELETE pendente bloqueia operações e falha de sincronização não repete o DELETE', async () => {
    const [taskDeleteGate, release] = gate(); const f = setupFetch({
      tasksByDemand: { 1: [T(36, 'Tarefa a excluir'), T(37, 'Tarefa preservada', { ordem: 1 })] },
      taskDeleteGate,
      taskResponseQueues: { 1: [null, { status: 503, data: { detail: 'Falha ao atualizar a lista.' } }] },
    }); renderApp(); await openTasks()
    await screen.findByRole('heading', { name: 'Tarefa a excluir', level: 4 }); startDelete('Tarefa a excluir'); click('Excluir')
    await waitFor(() => expect(f.getTaskDeleteRequests()).toBe(1)); expect(btn('Nova tarefa')).toBeDisabled()
    release(); await alert(/Tarefa excluída, mas a lista não foi atualizada/)
    fireEvent.click(within(region()).getByRole('button', { name: 'Tentar novamente' }))
    await waitFor(() => expect(headings()).toEqual(['Tarefa preservada'])); expect(f.getTaskDeleteRequests()).toBe(1)
  })

})

describe('Tarefas: listagem', () => {
  it('carrega só ao expandir, mostra ordem recebida e recarrega ao reabrir', async () => {
    const [taskGate, release] = gate(); const f = setupFetch({
      taskGates: { 1: taskGate },
      tasksByDemand: {
        1: [
          T(9, 'Segunda etapa', { descricao: 'Revisar os apontamentos.', ordem: 1, esforcoEstimadoMinutos: 45, situacao: 1 }),
          T(8, 'Primeira etapa'),
        ],
      },
    }); renderApp(); click('Demandas acadêmicas')
    await screen.findByText('Demanda gerenciada ativa'); expect(f.getTaskRequests()).toBe(0)
    const expand = btn('Ver tarefas de Demanda gerenciada ativa'); expect(expand).toHaveAttribute('aria-expanded', 'false')
    expect(expand).not.toHaveAttribute('aria-controls'); fireEvent.click(expand)
    expect(await screen.findByRole('status')).toHaveTextContent(/Carregando tarefas/); release()
    await screen.findByRole('heading', { name: 'Segunda etapa', level: 4 }); expect(headings()).toEqual(['Segunda etapa', 'Primeira etapa'])
    for (const text of ['Etapa 2', '45 min', 'Em andamento', 'Pendente']) {
      expect(within(region()).getByText(text)).toBeInTheDocument()
    }; expect(btn('Ocultar tarefas de Demanda gerenciada ativa')).toHaveAttribute('aria-controls', 'demand-tasks-1')
    click('Ocultar tarefas de Demanda gerenciada ativa'); click('Ver tarefas de Demanda gerenciada ativa')
    await screen.findByRole('heading', { name: 'Segunda etapa', level: 4 }); expect(f.getTaskRequests(1)).toBe(2)
  })

  it.each([
    ['rede', { error: new TypeError('Failed to fetch') }, 'Não foi possível carregar as tarefas'],
    ['HTTP 404', { status: 404, data: { detail: 'Demanda não encontrada.' } }, 'Demanda não encontrada'],
  ])('falha %s na consulta permite tentar novamente sem virar lista vazia', async (_n, falha, texto) => {
    const f = setupFetch({
      taskResponseQueues: { 1: [falha, { status: 200, data: [T(2, 'Tarefa recuperada', { esforcoEstimadoMinutos: 30 })] }] },
    }); renderApp(); await openTasks()
    await alert(texto); expect(screen.queryByText('Nenhuma tarefa cadastrada para esta demanda.')).not.toBeInTheDocument()
    click('Tentar novamente'); expect(await screen.findByRole('heading', { name: 'Tarefa recuperada', level: 4 })).toBeInTheDocument()
    expect(f.getTaskRequests(1)).toBe(2)
  })

  it('resposta tardia da demanda anterior é abortada e não substitui a lista atual', async () => {
    const [taskGate, release] = gate(); const f = setupFetch({
      taskGates: { 1: taskGate },
      tasksByDemand: { 1: [T(1, 'Resposta antiga')], 3: [T(3, 'Resposta atual', { demandaAcademicaId: 3, situacao: 2 })] },
    }); renderApp(); await openTasks()
    const call = f.mock.calls.find(([u]) => u === '/api/demandas-academicas/1/tarefas'); click('Ver tarefas de Trabalho concluído')
    expect(await screen.findByRole('heading', { name: 'Resposta atual', level: 4 })).toBeInTheDocument()
    expect(call[1].signal.aborted).toBe(true); release()
    await waitFor(() => expect(screen.queryByText('Resposta antiga')).not.toBeInTheDocument())
    expect(screen.getByRole('heading', { name: 'Resposta atual', level: 4 })).toBeInTheDocument()
  })

  it('StrictMode mantém uma única lista, abortando a primeira consulta', async () => {
    const f = setupFetch({ tasksByDemand: { 1: [T(1, 'Lista sob StrictMode')] } }); renderApp({ strict: true }); await openTasks()
    expect(await screen.findByRole('heading', { name: 'Lista sob StrictMode', level: 4 })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { name: 'Lista sob StrictMode', level: 4 })).toHaveLength(1)
    const calls = f.mock.calls.filter(([u]) => u === '/api/demandas-academicas/1/tarefas'); expect(calls).toHaveLength(2)
    expect(calls[0][1].signal.aborted).toBe(true); expect(calls[1][1].signal.aborted).toBe(false)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
