import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { useContestTopics } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopics'
const eq=(a,b)=>expect(a).toEqual(b); const mo=(a,b)=>expect(a).toMatchObject(b)
const never=(m)=>expect(m).not.toHaveBeenCalled()
const t=(id,disciplinaEditalId=2)=>({id,disciplinaEditalId,topicoPaiId:null,
  descricao:`Tópico ${id}`,ordem:0,status:'Pendente'}); const topicos=[t(1),t(2)]
const P=(concursoId,disciplinaId,active=true)=>({concursoId,disciplinaId,active})
function mount(apiGet,props=P(10,2)){
  const r=renderHook((p)=>useContestTopics({...p,apiGet}),{initialProps:props})
  return {...r,get state(){return r.result.current.state},
    get retry(){return r.result.current.retry}}}
const until=(m,status)=>waitFor(()=>expect(m.state.status).toBe(status))
it.each([
  ['sem concurso', P(null,2)],
  ['sem disciplina', P(10,null)],
  ['inativo', P(10,2,false)],
])('não consulta %s', (_n, props) => {
  const apiGet = vi.fn(); const m = mount(apiGet, props); never(apiGet); mo(m.state, { status: 'loading', data: null })
})
it.each([
  ['lista vazia', () => Promise.resolve([]), { status: 'success', data: [] }],
  ['erro de rede', () => Promise.reject(new Error('Falha de rede')), { status: 'error', error: 'Falha de rede' }],
  ['404 disciplina é erro, não vazia', () => Promise.reject(new HttpError('Não encontrada.', 404)),
    { status: 'error', data: null, error: expect.stringMatching(/disciplina selecionada não foi encontrada/i) }],
  ['não-lista rejeitada', () => Promise.resolve(null),
    { status: 'error', error: expect.stringMatching(/lista inválida/i) }],
])('%s', async (_n, responder, esperado) => {
  const m = mount(vi.fn(responder)); await until(m, esperado.status); mo(m.state, esperado)
})
it('retry; preserva dados em nova consulta', async () => {
  const apiGet = vi.fn().mockRejectedValueOnce(new Error('Falha de rede')).mockResolvedValueOnce(topicos)
    .mockRejectedValueOnce(new Error('Falha ao atualizar')); const m = mount(apiGet); await until(m, 'error')
  act(() => m.retry()); await until(m, 'success'); eq(m.state.data, topicos)
  act(() => m.retry()); mo(m.state, { status: 'loading', data: topicos })
  await until(m, 'error'); eq(m.state.data, topicos); expect(apiGet).toHaveBeenCalledTimes(3)
})
it('consulta; troca sem dados alheios', async () => {
  const outros = [t(7, 3)]
  const apiGet = vi.fn().mockResolvedValueOnce(topicos).mockResolvedValueOnce(outros).mockResolvedValueOnce([])
  const m = mount(apiGet); await until(m, 'success'); eq(m.state.data, topicos)
  expect(apiGet).toHaveBeenCalledWith('/api/concursos/10/disciplinas/2/topicos', expect.any(AbortSignal))
  m.rerender(P(10,3))
  mo(m.state, { status: 'loading', data: null }); await until(m, 'success')
  expect(apiGet).toHaveBeenLastCalledWith('/api/concursos/10/disciplinas/3/topicos', expect.any(AbortSignal))
  eq(m.state.data, outros); m.rerender(P(20,3))
  mo(m.state, { status: 'loading', data: null }); await until(m, 'success')
  expect(apiGet).toHaveBeenLastCalledWith('/api/concursos/20/disciplinas/3/topicos', expect.any(AbortSignal))
  eq(m.state.data, [])
})
it('aborta ao trocar/desmontar e ignora resposta anterior', async () => {
  const signals = []; const apiGet = vi.fn((_p, signal) => { signals.push(signal); return new Promise(() => {}) })
  const m = mount(apiGet); m.rerender(P(10,3))
  expect(signals[0].aborted).toBe(true)
  m.unmount(); expect(signals[1].aborted).toBe(true); {

  let resolveFirst; const apiGet = vi.fn().mockImplementationOnce(() => new Promise((r) => { resolveFirst = r }))
    .mockResolvedValueOnce([]); const m = mount(apiGet); act(() => m.retry()); await until(m, 'success')
  await act(async () => { resolveFirst(topicos) }); mo(m.state, { status: 'success', data: [] })
} })
