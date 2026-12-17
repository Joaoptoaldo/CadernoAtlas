import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { btn, click, set, gate, clickDisabled, expectAlert, noConfirm, goPlanning, goDemands, consultTasks, findTaskHeading, expectBtnDisabled, expectBtnEnabled, findRequest, findText, label, clickFirstButton } from '../helpers/ui.js'
import { mountApp, mountAppWithPreview } from '../helpers/mountApp.js'

const T = (id, titulo, extra = {}) => ({ id, demandaAcademicaId: 1, titulo, descricao: null, ordem: 0, esforcoEstimadoMinutos: null, situacao: 0, ...extra })
const region = () => screen.getByRole('region', { name: 'Tarefas de Demanda gerenciada ativa' })
const regionBtn = (name) => within(region()).getByRole('button', { name })
const headings = () => within(region()).getAllByRole('heading', { level: 4 }).map((h) => h.textContent)
const saveTask = () => click('Salvar tarefa'); const setTaskTitle = (titulo) => set('Título da tarefa', titulo)
async function openTasks() { goDemands(); await findText('Demanda gerenciada ativa'); click('Ver tarefas de Demanda gerenciada ativa') }
async function newTask(titulo) { await openTasks(); click('Nova tarefa'); setTaskTitle(titulo); saveTask() }
async function openTaskEdit() { await openTasks(); await findTaskHeading('Tarefa atual'); clickFirstButton(/^Editar tarefa /) }
const mountWithTasks = (tasks, extra = {}) => mountApp({ tasksByDemand: { 1: tasks }, ...extra })
const deleteTaskBtn = (titulo) => regionBtn(`Excluir tarefa ${titulo}`)
const deleteTask = (titulo) => { fireEvent.click(deleteTaskBtn(titulo)); click('Excluir') }

describe('Tarefas', () => {
  it('valida sem API e cria com payload normalizado', async () => {
    const f = await mountApp(); await openTasks(); click('Nova tarefa')
    setTaskTitle('  x '); fireEvent.submit(btn('Salvar tarefa').closest('form'))
    await findText(/entre 2 e 150 caracteres/); expect(f.getTaskPostRequests()).toBe(0)
    setTaskTitle('  Ler capítulo  '); set('Descrição (opcional)', '  Fazer anotações  ')
    set('Esforço estimado em minutos (opcional)', '45'); saveTask(); await findTaskHeading('Ler capítulo')
    expect(JSON.parse(findRequest(f, 'POST')[1].body)).toEqual({ titulo: 'Ler capítulo', descricao: 'Fazer anotações', esforcoEstimadoMinutos: 45 })
  })
  it('POST pendente bloqueia; incerto (500) exige consulta sem repetir', async () => {
    const [taskCreateGate, release] = gate()
    const f = await mountAppWithPreview({ taskCreateGate,
      taskCreateResponses: [{ status: 500, data: { detail: 'Falha temporária.' } }] })
    await newTask('Tarefa incerta'); await waitFor(() => expect(f.getTaskPostRequests()).toBe(1))
    fireEvent.submit(document.getElementById('create-task-form-1')) // reenvio pendente não duplica
    goPlanning()
    for (const name of ['Atualizar dados', 'Gerar prévia', 'Confirmar planejamento']) clickDisabled(name)
    expect(f.getTaskPostRequests()).toBe(1)
    goDemands(); release()
    await expectAlert(/Não foi possível confirmar se a tarefa foi criada/); expectBtnDisabled('Salvar tarefa')
    goPlanning(); noConfirm(); goDemands(); consultTasks(); await findText(/Consulta concluída\. Revise a lista/)
    expectBtnEnabled('Salvar tarefa'); expect(f.getTaskPostRequests()).toBe(1)
  })
  // 400 mantendo prévia/campo já coberto em disponibilidades e demandas; aqui o ramo é o 409.
  it('criação 409 preserva campo e invalida a prévia', async () => {
    const detail = 'Reabra a demanda antes de adicionar novas tarefas.'
    const f = await mountAppWithPreview({ taskCreateResponses: [{ status: 409, data: { detail } }] })
    await newTask('Tarefa mantida')
    await expectAlert(detail); expect(label('Título da tarefa')).toHaveValue('Tarefa mantida')
    expect(f.getTaskPostRequests()).toBe(1); goPlanning(); noConfirm()
  })
  it('edição: DTO reposiciona, payload exato e invalida a prévia', async () => {
    const tasks = [T(7, 'Tarefa atual', { descricao: 'Descrição atual', esforcoEstimadoMinutos: 45, situacao: 1 }),
      T(8, 'Outra tarefa', { ordem: 1 }), T(9, 'Terceira tarefa', { ordem: 2 })]
    const f = await mountAppWithPreview({ tasksByDemand: { 1: tasks } }); await openTaskEdit()
    setTaskTitle('Tarefa atualizada'); set('Descrição da tarefa', 'Detalhes novos')
    set('Posição da tarefa', '3'); set('Esforço estimado da tarefa em minutos', '90'); set('Situação da tarefa', '2')
    saveTask()
    await waitFor(() => expect(headings()).toEqual(['Outra tarefa', 'Terceira tarefa', 'Tarefa atualizada']))
    const put = findRequest(f, 'PUT'); expect(put[0]).toBe('/api/demandas-academicas/1/tarefas/7')
    expect(JSON.parse(put[1].body)).toEqual({ titulo: 'Tarefa atualizada', descricao: 'Detalhes novos', ordem: 2, esforcoEstimadoMinutos: 90, situacao: 2 })
    goPlanning(); noConfirm()
  })
  it('exclusão pendente bloqueia; exclui só a escolhida', async () => {
    const [taskDeleteGate, release] = gate()
    const f = await mountWithTasks([T(36, 'Tarefa a excluir'), T(37, 'Tarefa preservada', { ordem: 1 })], { taskDeleteGate })
    await openTasks(); await findTaskHeading('Tarefa a excluir'); deleteTask('Tarefa a excluir')
    await waitFor(() => expect(f.getTaskDeleteRequests()).toBe(1)); expectBtnDisabled('Nova tarefa')
    release(); await waitFor(() => expect(headings()).toEqual(['Tarefa preservada']))
    expect(f.getTaskDeleteRequests()).toBe(1)
  })
})
