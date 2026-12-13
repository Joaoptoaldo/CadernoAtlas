import { expect, it } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { eq, listCase, listWithData, mo, settle, until } from '../contest-disciplines/contestTestHarness.jsx'
import { useContestTopics } from '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopics'

const topic = (id, disciplinaEditalId = 2) => ({ id, disciplinaEditalId,
  topicoPaiId: null, descricao: `Tópico ${id}`, ordem: 0, status: 'Pendente' })
const list = [topic(1), topic(2)]
const props = { concursoId: 10, disciplinaId: 2, active: true }

it.each([
  ['sem concurso', undefined, { concursoId: null, disciplinaId: 2, active: true }, 'loading', null],
  ['sem disciplina', undefined, { concursoId: 10, disciplinaId: null, active: true }, 'loading', null],
  ['visão inativa', undefined, { concursoId: 10, disciplinaId: 2, active: false }, 'loading', null],
  ['404 é erro, não lista vazia', new HttpError('Não encontrada.', 404), props,
    'error', expect.stringMatching(/disciplina selecionada não foi encontrada/i)],
  ['resposta que não é lista', null, props, 'error', expect.stringMatching(/lista inválida/i)],
])('%s', async (_name, response, caseProps, status, error) =>
  listCase({ useHook: useContestTopics, path: '/api/concursos/10/disciplinas/2/topicos',
    response, props: caseProps, status, error }))

it('retry preserva dados; troca de contexto e abortos sem dados alheios', async () => {
  const { m, calls } = await listWithData(useContestTopics, props, list)
  // Troca de disciplina com consulta pendente: aborta e limpa os dados.
  m.rerender({ concursoId: 10, disciplinaId: 3, active: true })
  mo(m.state, { status: 'loading', data: null })
  eq([calls[2].signal.aborted, calls[3].path],
    [true, '/api/concursos/10/disciplinas/3/topicos'])
  await settle(calls[3], [topic(7, 3)])
  await until(m, 'success')
  eq(m.state.data, [topic(7, 3)])

  m.rerender({ concursoId: 20, disciplinaId: 3, active: true })
  mo(m.state, { status: 'loading', data: null })
  eq(calls[4].path, '/api/concursos/20/disciplinas/3/topicos')
  await settle(calls[4], [])
  await until(m, 'success')
  eq(m.state.data, [])

  await settle(calls[2], list)
  eq(m.state.data, [])
  m.unmount()
  eq(calls[4].signal.aborted, true)
})
