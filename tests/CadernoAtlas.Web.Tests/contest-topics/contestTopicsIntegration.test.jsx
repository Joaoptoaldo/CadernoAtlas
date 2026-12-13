import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Panel from '../../../src/CadernoAtlas.Web/src/features/contest-topics/ContestTopicsPanel'
import { clearAllUncertainTopicDeletions } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainDeletions'
import { clearAllUncertainTopicEdits } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicUncertainEdits'
// Integração painel + hooks reais, fetch mockado.
const PATH = '/api/concursos/10/disciplinas/2/topicos'; const contest = { id: 10, nome: 'Concurso' }
const discipline = { id: 2, concursoId: 10, nome: 'Constitucional', ordem: 0 }; const CC = 'Controle de Constitucionalidade'; const DF = 'Direitos Fundamentais'
const t = (id, topicoPaiId, descricao, ordem, status) => ({ id, disciplinaEditalId: 2, topicoPaiId, descricao, ordem, status })
const initial = [t(1, null, CC, 0, 'Estudando'), t(2, 1, 'Controle concentrado', 0, 'Pendente'),
  t(3, 2, 'ADI', 0, 'Pendente'), t(4, 1, 'Controle difuso', 1, 'Revisar'), t(5, null, DF, 1, 'Estudado'), t(6, 5, 'Direitos individuais', 0, 'Pendente')]
const created = t(7, null, 'Organização', 2, 'Pendente'); const DEL_KEY = 'cadernoatlas:uncertain-topic-deletions'
const seed = (ids) => sessionStorage.setItem(DEL_KEY, JSON.stringify(ids.map((id) => ({
  concursoId: 10, disciplinaId: 2, topicoId: id, descricao: initial[id - 1].descricao,
  ordem: initial[id - 1].ordem, operation: 'delete', timestamp: Date.now() }))))
const stored = () => JSON.parse(sessionStorage.getItem(DEL_KEY) ?? '[]')
const EDIT_KEY = 'cadernoatlas:uncertain-topic-edits'
const seedEdits = (edits) => sessionStorage.setItem(EDIT_KEY, JSON.stringify(edits))
const storedEdits = () => JSON.parse(sessionStorage.getItem(EDIT_KEY) ?? '[]')
function api(handler) {
  const calls = []
  vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url
    const method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(init.body) : null
    calls.push({ method, url, body })
    const result = handler(method, url, body)
    if (!result) throw new Error(`fetch inesperado: ${method} ${url}`)
    const [data, status = 200] = result
    return { ok: status >= 200 && status < 300, status, json: async () => data }
  }))
  return { calls, count: (m, url) => calls.filter((c) => c.method === m && (!url || c.url === url)).length }
}
const netFail = () => { throw new TypeError('Failed to fetch') }
function mount() {
  const onBack = vi.fn()
  const view = render(<Panel contest={contest} discipline={discipline} onBack={onBack} />)
  return { onBack, unmount: view.unmount }
}
const btn = (name) => screen.getByRole('button', { name }); const press = (name) => fireEvent.click(btn(name))
const fbtn = (form, name) => form.getByRole('button', { name })
const dlg = (name) => screen.getByRole('dialog', name ? { name } : undefined); const findTxt = (t) => screen.findByText(t)
const click = (el) => fireEvent.click(el); const CREATE_FORM = 'Formulário de cadastro de tópico'; const DEL_BANNER = 'Resultado da exclusão ainda não confirmado'
const banners = (n) => expect(screen.getAllByText(DEL_BANNER)).toHaveLength(n); const dlgClick = (name) => click(within(dlg()).getByRole('button', { name }))
async function cadastrar() {
  press('Cadastrar tópico')
  const form = within(screen.getByRole('form', { name: CREATE_FORM }))
  fireEvent.change(form.getByLabelText('Descrição do tópico'), { target: { value: created.descricao } })
  click(fbtn(form, 'Cadastrar tópico'))
}
const clearAll = () => { clearAllUncertainTopicDeletions(); clearAllUncertainTopicEdits(); sessionStorage.clear() }
afterEach(() => { cleanup(); vi.unstubAllGlobals()
  clearAll(); vi.clearAllMocks() })
const hasText = (el, t) => expect(el).toHaveTextContent(t); const txt = (t) => expect(screen.getByText(t)).toBeInTheDocument()
const noTxt = (t) => expect(screen.queryByText(t)).not.toBeInTheDocument()
const dis = (...els) => els.forEach((e) => expect(e).toBeDisabled()); const en = (...els) => els.forEach((e) => expect(e).toBeEnabled())
const ed = (p) => btn(`Editar tópico ${p}`); const ex = (p) => btn(`Excluir tópico ${p}`)
const add = (p) => btn(`Adicionar subtópico a ${p}`); const consultar = (p) => btn(`Consultar novamente a exclusão de ${p}`)
const encerrar = (p) => btn(`Encerrar acompanhamento e liberar tópico ${p}`); const times = (fn, n) => expect(fn).toHaveBeenCalledTimes(n)
const until = (fn) => waitFor(fn)
describe('integração tópicos (hooks reais)', () => {
  it('sync-failed sem repetir POST; cascata e incerta 404 sem repetir DELETE', async () => {
    let listCalls = 0
    const { count } = api((m, url) => {
      if (m === 'GET' && url === PATH) { listCalls += 1
        if (listCalls === 3) netFail()
        return [listCalls >= 4 ? [...initial, created] : initial] }
      if (m === 'POST') return [created, 201]
    })
    mount(); await findTxt(CC); await cadastrar(); await findTxt('Operação realizada, mas a lista não foi atualizada')
    expect(count('POST')).toBe(1); expect(screen.getByRole('form', { name: CREATE_FORM })).toBeInTheDocument(); press('Atualizar lista')
    await until(() => expect(screen.queryByRole('form', { name: CREATE_FORM })).not.toBeInTheDocument())
    await findTxt(created.descricao); expect(count('POST')).toBe(1); expect(listCalls).toBe(4); cleanup()
    let phase = 1; let listCalls2 = 0; let consulted = false
    const { calls: calls2, count: count2 } = api((m, url) => {
      if (m === 'GET' && url === PATH) { listCalls2 += 1
        if (phase === 1) return [listCalls2 === 1 ? initial : initial.filter((x) => x.id >= 5)]
        return [consulted ? initial.filter((x) => x.id < 5) : initial] }
      if (m === 'DELETE' && url === `${PATH}/1`) return [null, 204]
      if (m === 'DELETE' && url === `${PATH}/5`) netFail()
      if (m === 'GET' && url === `${PATH}/5`) { consulted = true; return [{ message: 'Tópico não encontrado.' }, 404] }
    })
    mount(); await findTxt('ADI'); click(ex(CC)); dlgClick('Excluir tópico'); await until(() => noTxt(CC)); noTxt('ADI'); txt(DF)
    expect(calls2.filter((c) => c.method === 'DELETE').map((c) => c.url)).toEqual([`${PATH}/1`])
    cleanup(); clearAll(); phase = 2 // incerta 404
    mount(); await findTxt(DF); click(ex(DF)); dlgClick('Excluir tópico'); await findTxt(DEL_BANNER)
    expect(count2('DELETE', `${PATH}/5`)).toBe(1); en(btn('Voltar às disciplinas')); click(consultar(DF))
    await until(() => noTxt(DF)); noTxt('Direitos individuais'); txt(CC)
    expect(count2('GET', `${PATH}/5`)).toBe(1); expect(count2('DELETE', `${PATH}/5`)).toBe(1)
  })
  it('liberação integrada: 2 pendências restauradas, independente, risco, encerra só a selecionada', async () => {
    seed([1, 5]); let isCreated = false
    const { count } = api((m, url) => {
      if (m === 'GET' && url === PATH) return [isCreated ? [...initial, created] : initial]
      if (m === 'GET' && url === `${PATH}/1`) return [initial[0]]
      if (m === 'GET' && url === `${PATH}/5`) return [initial[4]]
      if (m === 'POST') { isCreated = true; return [created, 201] }
    })
    const first = mount()
    expect(await screen.findAllByText(DEL_BANNER)).toHaveLength(2) // um aviso por pendência
    dis(btn('Cadastrar tópico')) // não verificadas bloqueiam
    en(btn('Voltar às disciplinas')); press('Voltar às disciplinas'); times(first.onBack, 1)
    first.unmount(); mount() // sair e retornar
    expect(await screen.findAllByText(DEL_BANNER)).toHaveLength(2); click(consultar(DF))
    await screen.findByRole('button', { name: `Encerrar acompanhamento e liberar tópico ${DF}` })
    click(consultar(CC)); await until(() => en(btn('Cadastrar tópico')))
    await cadastrar() // independente
    await findTxt(created.descricao); banners(2); dis(ed(DF)); dis(ed(CC)); click(encerrar(DF))
    const dialog = dlg()
    hasText(dialog, 'Você está encerrando o acompanhamento de uma exclusão cujo resultado ainda não foi confirmado.')
    hasText(dialog, /não cancela nem desfaz a requisição DELETE original/); hasText(dialog, /deixará de proteger esta região/)
    dlgClick('Cancelar') // cancelar mantém as duas
    banners(2); expect(stored()).toHaveLength(2); dis(ed(DF)); click(encerrar(DF)); dlgClick('Encerrar acompanhamento'); await until(() => banners(1))
    en(ed(DF)); en(add(DF)); dis(ed(CC)) // só a selecionada liberada
    expect(stored()).toEqual([expect.objectContaining({ topicoId: 1 })])
    expect(count('DELETE')).toBe(0); expect(count('PUT')).toBe(0); expect(count('POST')).toBe(1)
  })
  it('leitura falhando e storage corrompido avisam global sem banner', async () => {
    seed([5])
    api((m, url) => {
      if (m === 'GET' && url === PATH) return [initial]
    })
    const getItem = vi.spyOn(Storage.prototype, 'getItem') .mockImplementation(() => { throw new Error('SecurityError') })
    try {
      mount(); await findTxt(DF); noTxt(DEL_BANNER); txt('Armazenamento da aba indisponível')
      txt(/Não foi possível recuperar as pendências desta aba/); txt(/acompanhamento está apenas em memória/)
      dis(btn('Cadastrar tópico')); en(btn('Voltar às disciplinas')); press('Entendi, continuar'); en(btn('Cadastrar tópico'))
    } finally { getItem.mockRestore() }
    cleanup(); clearAll(); vi.resetModules()
    sessionStorage.setItem(DEL_KEY, 'não-é-json')
    api((m, url) => {
      if (m === 'GET' && url === PATH) return [initial]
    })
    const { default: FreshPanel } = await import('../../../src/CadernoAtlas.Web/src/features/contest-topics/ContestTopicsPanel')
    render(<FreshPanel contest={contest} discipline={discipline} onBack={vi.fn()} />)
    await findTxt(DF); noTxt(DEL_BANNER); txt('Armazenamento da aba indisponível'); dis(btn('Cadastrar tópico'))
  })
  it('liberação com gravação falhando avisa global e pendência reaparece ao recarregar', async () => {
    seed([5])
    api((m, url) => {
      if (m === 'GET' && url === PATH) return [initial]
      if (m === 'GET' && url === `${PATH}/5`) return [initial[4]]
    })
    const first = mount()
    await findTxt(DEL_BANNER); click(consultar(DF))
    const release = await screen.findByRole('button', { name: `Encerrar acompanhamento e liberar tópico ${DF}` })
    await until(() => expect(release).toBeEnabled())
    const setItem = vi.spyOn(Storage.prototype, 'setItem') .mockImplementation(() => { throw new Error('QuotaExceededError') })
    try {
      click(release); dlgClick('Encerrar acompanhamento'); await until(() => noTxt(DEL_BANNER))
      txt('Armazenamento da aba indisponível'); txt(/pode reaparecer ao recarregar/); dis(btn('Cadastrar tópico'))
    } finally { setItem.mockRestore() }
    expect(stored()).toHaveLength(1)
    first.unmount(); vi.resetModules()
    const { default: FreshPanel } = await import( '../../../src/CadernoAtlas.Web/src/features/contest-topics/ContestTopicsPanel')
    render(<FreshPanel contest={contest} discipline={discipline} onBack={vi.fn()} />)
    await findTxt(DEL_BANNER)
    consultar(DF)
    dis(ed(DF))
  })

  it('edições incertas: PUT incerto, cancelar, keep só GET e retry um PUT', async () => {
    let putFails = true; let applied = false
    const { count } = api((m, url, body) => {
      if (m === 'GET' && url === PATH) return [applied
        ? initial.map((x) => x.id === 5 ? { ...x, descricao: 'Direitos revisados', status: 'Revisar' } : x)
        : initial]
      if (m === 'GET' && url === `${PATH}/1`) return [initial[0]]
      if (m === 'GET' && url === `${PATH}/5`) return [applied
        ? { ...initial[4], descricao: 'Direitos revisados', status: 'Revisar' } : initial[4]]
      if (m === 'PUT' && url === `${PATH}/1`) netFail()
      if (m === 'PUT' && url === `${PATH}/5`) {
        if (putFails) netFail()
        applied = true; return [{ ...initial[4], ...body }]
      }
    })
    mount(); await findTxt(CC); click(ed(CC))
    const form = within(screen.getByRole('form', { name: 'Formulário de edição de tópico' }))
    fireEvent.change(form.getByLabelText('Descrição do tópico'), { target: { value: 'Controle revisado' } })
    click(fbtn(form, 'Salvar alterações'))
    await screen.findAllByText('Resultado da edição ainda não confirmado')
    expect(storedEdits()).toHaveLength(1); expect(count('PUT', `${PATH}/1`)).toBe(1)
    click(fbtn(form, 'Cancelar')) // cancelar preserva a pendência
    await until(() => expect(screen.queryByRole('form', { name: 'Formulário de edição de tópico' })).not.toBeInTheDocument())
    expect(screen.getAllByText('Resultado da edição ainda não confirmado')).toHaveLength(1)
    // segunda edição incerta coexistindo
    click(ed(DF))
    const form2 = within(screen.getByRole('form', { name: 'Formulário de edição de tópico' }))
    fireEvent.change(form2.getByLabelText('Descrição do tópico'), { target: { value: 'Direitos revisados' } })
    fireEvent.change(form2.getByLabelText('Status de estudo'), { target: { value: 'Revisar' } })
    click(fbtn(form2, 'Salvar alterações'))
    await until(() => expect(storedEdits()).toHaveLength(2))
    click(fbtn(form2, 'Cancelar')); expect(storedEdits()).toHaveLength(2)
    // consultar as duas: different nas duas
    click(btn(`Consultar novamente a edição de ${CC}`))
    await screen.findByRole('button', { name: `Usar dados atuais do servidor para ${CC}` })
    click(btn(`Consultar novamente a edição de ${DF}`))
    await screen.findByRole('button', { name: `Reaplicar minhas alterações em ${DF}` })
    // keep: só GET, resolve só a selecionada
    const putsBefore = count('PUT')
    await until(() => en(btn(`Usar dados atuais do servidor para ${CC}`)))
    click(btn(`Usar dados atuais do servidor para ${CC}`)); dlgClick('Usar dados atuais')
    await until(() => expect(storedEdits()).toHaveLength(1))
    expect(count('PUT')).toBe(putsBefore); expect(storedEdits()).toEqual([expect.objectContaining({ topicoId: 5 })])
    await until(() => en(ed(CC))); dis(ed(DF))
    // retry com nova falha: preserva e exige nova consulta
    await until(() => en(btn(`Reaplicar minhas alterações em ${DF}`)))
    click(btn(`Reaplicar minhas alterações em ${DF}`)); dlgClick('Reaplicar alterações')
    await findTxt(/Não foi possível confirmar o resultado da reaplicação/)
    expect(storedEdits()).toHaveLength(1)
    expect(screen.queryByRole('button', { name: `Reaplicar minhas alterações em ${DF}` })).not.toBeInTheDocument()
    click(btn(`Consultar novamente a edição de ${DF}`))
    await screen.findByRole('button', { name: `Reaplicar minhas alterações em ${DF}` })
    putFails = false
    await until(() => en(btn(`Reaplicar minhas alterações em ${DF}`)))
    click(btn(`Reaplicar minhas alterações em ${DF}`)); dlgClick('Reaplicar alterações')
    await until(() => noTxt('Resultado da edição ainda não confirmado'))
    expect(storedEdits()).toEqual([]); await until(() => en(ed('Direitos revisados')))
    expect(count('PUT', `${PATH}/5`)).toBe(3) // original + reaplicação falha + reaplicação ok
    expect(count('PUT', `${PATH}/1`)).toBe(1)
  })
})
