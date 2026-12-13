import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { btn, click, set, gate, clickDisabled, expectAlert, noConfirm, goPlanning, goDemands, consultTasks, findTaskHeading, expectBtnDisabled, expectBtnEnabled, findRequest, findText, expectNoRole, expectNoText, label, clickFirstButton } from '../helpers/ui.js'
import { mountApp, mountAppWithPreview } from '../helpers/mountApp.js'

const T = (id, titulo, extra = {}) => ({
  id, demandaAcademicaId: 1, titulo, descricao: null, ordem: 0, esforcoEstimadoMinutos: null, situacao: 0, ...extra,
})
const region = () => screen.getByRole('region', { name: 'Tarefas de Demanda gerenciada ativa' })
const regionBtn = (name) => within(region()).getByRole('button', { name })
const headings = () => within(region()).getAllByRole('heading', { level: 4 }).map((h) => h.textContent)
const saveTask = () => click('Salvar tarefa')
const setTaskTitle = (titulo) => set('Título da tarefa', titulo)
async function openTasks() {
  goDemands(); await findText('Demanda gerenciada ativa'); click('Ver tarefas de Demanda gerenciada ativa')
}
async function newTask(titulo) {
  await openTasks(); click('Nova tarefa'); setTaskTitle(titulo); saveTask()
}
async function openTaskEdit() {
  await openTasks(); await findTaskHeading('Tarefa atual'); clickFirstButton(/^Editar tarefa /)
}
async function editTask(titulo = 'Alteração mantida') {
  await openTaskEdit(); setTaskTitle(titulo); saveTask()
}
const mountWithTasks = (tasks, extra = {}) => mountApp({ tasksByDemand: { 1: tasks }, ...extra })
const deleteTaskBtn = (titulo) => regionBtn(`Excluir tarefa ${titulo}`)
const startDelete = (titulo) => fireEvent.click(deleteTaskBtn(titulo))
const deleteTask = (titulo) => { startDelete(titulo); click('Excluir') }

describe('Tarefas', () => {
  it('valida sem API e cria com payload normalizado', async () => {
    const f = mountApp(); await openTasks(); click('Nova tarefa')
    setTaskTitle('  x '); fireEvent.submit(btn('Salvar tarefa').closest('form'))
    await findText(/entre 2 e 150 caracteres/)
    expect(f.getTaskPostRequests()).toBe(0)
    setTaskTitle('  Ler capítulo  '); set('Descrição (opcional)', '  Fazer anotações  ')
    set('Esforço estimado em minutos (opcional)', '45'); saveTask()
    await findTaskHeading('Ler capítulo')
    const post = findRequest(f, 'POST')
    expect(post[0]).toBe('/api/demandas-academicas/1/tarefas')
    expect(JSON.parse(post[1].body)).toEqual({ titulo: 'Ler capítulo', descricao: 'Fazer anotações', esforcoEstimadoMinutos: 45 })
    expect([f.getTaskPostRequests(), f.getTaskRequests(1)]).toEqual([1, 2])
  })

  it('POST pendente bloqueia; incerto (500) exige consulta sem repetir', async () => {
    const [taskCreateGate, release] = gate(); const f = await mountAppWithPreview({
      taskCreateGate, taskCreateResponses: [{ status: 500, data: { detail: 'Falha temporária.' } }],
    }); await newTask('Tarefa incerta')
    await waitFor(() => expect(f.getTaskPostRequests()).toBe(1)); fireEvent.submit(document.getElementById('create-task-form-1'))
    const counts = [f.getDemandListRequests(), f.getAllDemandRequests(), f.getAvailabilityRequests()]
    goPlanning()
    for (const name of ['Atualizar dados', 'Gerar prévia', 'Confirmar planejamento']) clickDisabled(name)
    expect([f.getDemandListRequests(), f.getAllDemandRequests(), f.getAvailabilityRequests()]).toEqual(counts)
    expect([f.getPreviewRequests(), f.getConfirmationPostRequests(), f.getTaskPostRequests()]).toEqual([1, 0, 1])
    goDemands(); release()
    await expectAlert(/Não foi possível confirmar se a tarefa foi criada/)
    expectBtnDisabled('Salvar tarefa')
    goPlanning(); noConfirm(); goDemands()
    consultTasks()
    await findText(/Consulta concluída\. Revise a lista/)
    expectBtnEnabled('Salvar tarefa'); expect(f.getTaskPostRequests()).toBe(1)
  })

  it.each([
    [400, 'O título informado não é válido.'],
    [409, 'Reabra a demanda antes de adicionar novas tarefas.'],
  ])('criação HTTP %s preserva campo; só 400 mantém prévia', async (status, detail) => {
    const opts = status === 400
      ? { taskCreateResponses: [{ status, data: { detail } }, null] }
      : { taskCreateResponses: [{ status, data: { detail } }] }
    const f = await mountAppWithPreview(opts); await newTask('Tarefa mantida')
    await expectAlert(detail); expect(label('Título da tarefa')).toHaveValue('Tarefa mantida')
    expect(f.getTaskPostRequests()).toBe(1); goPlanning()
    if (status === 400) {
      expectBtnEnabled('Confirmar planejamento')
      goDemands(); setTaskTitle('Tarefa corrigida'); saveTask()
      await findTaskHeading('Tarefa corrigida')
      expect(f.getTaskPostRequests()).toBe(2)
    } else noConfirm()
  })

  it('edição: 400 mantém prévia; DTO reposiciona e invalida', async () => {
    const tasks = [
      T(7, 'Tarefa atual', { descricao: 'Descrição atual', esforcoEstimadoMinutos: 45, situacao: 1 }),
      T(8, 'Outra tarefa', { ordem: 1 }), T(9, 'Terceira tarefa', { ordem: 2 }),
    ]; const f = await mountAppWithPreview({ tasksByDemand: { 1: tasks } })
    const impl = f.getMockImplementation(); let puts = 0
    f.mockImplementation(async (url, opts) => {
      if (opts?.method === 'PUT' && ++puts === 1) {
        return { ok: false, status: 400, json: async () => ({ detail: 'A situação informada não é válida.' }) }
      }
      return impl(url, opts)
    }); await openTaskEdit()
    expect(label('Título da tarefa')).toHaveValue('Tarefa atual')
    expect(label('Posição da tarefa')).toHaveValue(1)
    setTaskTitle('Tarefa atualizada'); set('Descrição da tarefa', 'Detalhes novos')
    set('Posição da tarefa', '3'); set('Esforço estimado da tarefa em minutos', '90'); set('Situação da tarefa', '2')
    saveTask(); await expectAlert('A situação informada não é válida.')
    expect(label('Título da tarefa')).toHaveValue('Tarefa atualizada')
    goPlanning(); expectBtnEnabled('Confirmar planejamento')
    goDemands(); saveTask()
    await waitFor(() => expect(headings()).toEqual(['Outra tarefa', 'Terceira tarefa', 'Tarefa atualizada']))
    const put = findRequest(f, 'PUT'); expect(put[0]).toBe('/api/demandas-academicas/1/tarefas/7')
    expect(JSON.parse(put[1].body)).toEqual({
      titulo: 'Tarefa atualizada', descricao: 'Detalhes novos', ordem: 2, esforcoEstimadoMinutos: 90, situacao: 2,
    }); expect(f.getTaskRequests(1)).toBe(2)
    goPlanning(); noConfirm()
  })

  it('PUT incerto (500) exige consulta sem repetir', async () => {
    const f = mountWithTasks([T(7, 'Tarefa atual')],
      { taskUpdateResponse: { status: 500, data: { detail: 'Falha temporária.' } } })
    await editTask('Tentativa incerta')
    await expectAlert(/Não foi possível confirmar se a tarefa foi atualizada/); expectBtnDisabled('Salvar tarefa')
    consultTasks(); await waitFor(() => expect(f.getTaskRequests(1)).toBe(2))
    expectNoRole('button', 'Salvar tarefa')
    expect(f.getTaskPutRequests()).toBe(1)
  })

  it('exclusão: cancelar sem DELETE; pendente bloqueia; exclui só a escolhida', async () => {
    const [taskDeleteGate, release] = gate()
    const f = mountWithTasks([T(36, 'Tarefa a excluir'), T(37, 'Tarefa preservada', { ordem: 1 })],
      { taskDeleteGate }); await openTasks()
    await findTaskHeading('Tarefa a excluir')
    startDelete('Tarefa a excluir'); click('Cancelar'); expect(f.getTaskDeleteRequests()).toBe(0)
    deleteTask('Tarefa a excluir')
    await waitFor(() => expect(f.getTaskDeleteRequests()).toBe(1)); expectBtnDisabled('Nova tarefa')
    release(); await waitFor(() => expect(headings()).toEqual(['Tarefa preservada']))
    expect([f.getTaskDeleteRequests(), f.getTaskRequests(1)]).toEqual([1, 2])
  })

  it('DELETE incerto (503) exige consulta sem repetir', async () => {
    const f = mountWithTasks([T(34, 'Tarefa incerta')],
      { taskDeleteResponse: { status: 503, data: { detail: 'Falha temporária ao excluir.' } } })
    await openTasks()
    await findTaskHeading('Tarefa incerta'); deleteTask('Tarefa incerta')
    await expectAlert(/Não foi possível confirmar se a tarefa foi excluída/); consultTasks()
    await waitFor(() => expect(f.getTaskRequests(1)).toBe(2))
    expect(deleteTaskBtn('Tarefa incerta')).toBeEnabled(); expect(f.getTaskDeleteRequests()).toBe(1)
  })

  it('DELETE definitivo (409) exige Atualizar lista', async () => {
    const f = mountWithTasks([T(38, 'Tarefa definitiva')],
      { taskDeleteResponse: { status: 409, data: { detail: 'Reabra a demanda antes de excluir a tarefa.' } } })
    await openTasks(); await findTaskHeading('Tarefa definitiva')
    deleteTask('Tarefa definitiva'); await expectAlert('Reabra a demanda antes de excluir a tarefa.')
    regionBtn('Atualizar lista de tarefas')
    expect(deleteTaskBtn('Tarefa definitiva')).toBeDisabled(); expect(f.getTaskDeleteRequests()).toBe(1)
    fireEvent.click(regionBtn('Atualizar lista de tarefas'))
    await waitFor(() => expect(deleteTaskBtn('Tarefa definitiva')).toBeEnabled())
    expect(f.getTaskRequests(1)).toBe(2); expect(f.getTaskDeleteRequests()).toBe(1)
  })

  it('listagem: só ao expandir; ordem e recarga', async () => {
    const tasks = [T(9, 'Segunda etapa', { ordem: 1, situacao: 1 }), T(8, 'Primeira etapa')]
    const f = mountWithTasks(tasks,
      { taskResponseQueues: { 1: [{ error: new TypeError('Failed to fetch') }, { status: 200, data: tasks }] } })
    goDemands()
    await findText('Demanda gerenciada ativa'); expect(f.getTaskRequests()).toBe(0)
    click('Ver tarefas de Demanda gerenciada ativa'); await expectAlert('Não foi possível carregar as tarefas')
    expectNoText('Nenhuma tarefa cadastrada para esta demanda.')
    click('Tentar novamente'); await findTaskHeading('Segunda etapa')
    expect(headings()).toEqual(['Segunda etapa', 'Primeira etapa'])
    click('Ocultar tarefas de Demanda gerenciada ativa'); click('Ver tarefas de Demanda gerenciada ativa')
    await findTaskHeading('Segunda etapa'); expect(f.getTaskRequests(1)).toBe(3)
  })
})
