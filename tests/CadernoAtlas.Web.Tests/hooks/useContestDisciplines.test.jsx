import { it } from 'vitest'
import { HttpError } from '../../../src/CadernoAtlas.Web/src/apiClient'
import { eq, listCase, listWithData, mo, settle, until } from '../contest-disciplines/contestTestHarness.jsx'
import { disciplinas } from '../contest-disciplines/contestDisciplinesTestHelpers.jsx'
import { useContestDisciplines } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplines'

const list = disciplinas.slice(0, 2)
const props = { concursoId: 10, active: true }

it.each([
  ['sem concurso', undefined, { concursoId: null, active: true }, 'loading', null],
  ['visão inativa', undefined, { concursoId: 10, active: false }, 'loading', null],
  ['404 é erro, não lista vazia', new HttpError('Não encontrado.', 404), props, 'error',
    'O concurso selecionado não foi encontrado. Verifique a lista de concursos e tente novamente.'],
  ['resposta que não é lista', null, props, 'error',
    'A API retornou uma lista inválida de disciplinas.'],
])('%s', async (_name, response, caseProps, status, error) =>
  listCase({ useHook: useContestDisciplines, path: '/api/concursos/10/disciplinas',
    response, props: caseProps, status, error }))

it('retry preserva dados; retry/troca/desmontar abortam e ignoram tardias', async () => {
  const { m, calls } = await listWithData(useContestDisciplines, props, list)
  await settle(calls[2], new Error('Falha ao atualizar'))
  await until(m, 'error')
  mo(m.state, { data: list, error: 'Falha ao atualizar' })

  // Retry e troca de concurso abortam a consulta pendente.
  m.retry()
  m.retry()
  eq(calls[3].signal.aborted, true)
  m.rerender({ concursoId: 20, active: true })
  mo(m.state, { status: 'loading', data: null })
  eq([calls[4].signal.aborted, calls[5].path],
    [true, '/api/concursos/20/disciplinas'])
  m.rerender(props)
  eq(calls[5].signal.aborted, true)
  await settle(calls[6], list)
  await until(m, 'success')

  const other = [{ id: 4, concursoId: 20, nome: 'Administrativo', ordem: 0 }]
  await settle(calls[4], other)
  await settle(calls[5], other)
  eq(m.state.data, list)
  m.unmount()
  eq(calls[6].signal.aborted, true)
})
