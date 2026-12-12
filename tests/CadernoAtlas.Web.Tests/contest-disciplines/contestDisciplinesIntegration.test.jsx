import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import ContestDisciplinesPanel from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/ContestDisciplinesPanel'
import { clearAllUncertainDisciplineDeletions } from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineUncertainDeletions'

// Integração painel + hooks reais (sem mock de hooks), com fetch
// mockado, no molde de StudySessions.create.test.jsx. Os testes
// unitários do painel mockam os dois hooks; aqui a costura entre
// painel, hook de consulta e hook de mutações é exercida de verdade.

const listPath = '/api/concursos/10/disciplinas'

const contest = {
  id: 10,
  nome: 'Concurso Nacional Unificado',
  orgao: 'Ministério da Gestão',
  banca: 'Fundação Cesgranrio',
  numeroEdital: '01/2027',
  dataPublicacao: '2026-12-01',
  dataProva: '2027-03-15',
  criadoEm: '2026-12-11T12:00:00Z',
  origensExternas: [],
}

const initialDisciplines = [
  { id: 1, concursoId: 10, nome: 'Direito Constitucional', ordem: 0 },
  { id: 2, concursoId: 10, nome: 'Língua Portuguesa', ordem: 1 },
  { id: 3, concursoId: 10, nome: 'Raciocínio Lógico', ordem: 2 },
]

const createdDiscipline = {
  id: 4,
  concursoId: 10,
  nome: 'Direito Administrativo',
  ordem: 3,
}

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  }
}

beforeEach(() => {
  clearAllUncertainDisciplineDeletions()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  clearAllUncertainDisciplineDeletions()
  sessionStorage.clear()
  vi.clearAllMocks()
})

describe('ContestDisciplinesPanel — integração com hooks reais', () => {
  it('cadastro confirmado com falha de sincronização fecha o formulário ao atualizar a lista sem repetir o POST', async () => {
    let listCalls = 0
    let postCalls = 0
    let postedBody = null

    // Chamadas GET à lista, em ordem: 1 = carregamento inicial;
    // 2 = consulta inicial do cadastro; 3 = atualização da lista
    // após o POST (falha de rede); 4 em diante = nova consulta
    // após "Atualizar lista", já com a disciplina criada.
    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init.method ?? 'GET'

      if (url === listPath && method === 'GET') {
        listCalls += 1

        if (listCalls === 3) {
          throw new TypeError('Failed to fetch')
        }

        const data =
          listCalls >= 4
            ? [...initialDisciplines, createdDiscipline]
            : initialDisciplines

        return jsonResponse(data)
      }

      if (url === listPath && method === 'POST') {
        postCalls += 1
        postedBody = JSON.parse(init.body)
        return jsonResponse(createdDiscipline, 201)
      }

      throw new Error(`fetch não esperado: ${method} ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    const onBack = vi.fn()

    render(<ContestDisciplinesPanel contest={contest} onBack={onBack} />)

    await screen.findByText('Direito Constitucional')
    expect(listCalls).toBe(1)

    fireEvent.click(
      screen.getByRole('button', { name: 'Cadastrar disciplina' }),
    )

    const form = within(
      screen.getByRole('form', {
        name: 'Formulário de cadastro de disciplina',
      }),
    )

    fireEvent.change(form.getByLabelText('Nome da disciplina'), {
      target: { value: 'Direito Administrativo' },
    })

    fireEvent.click(
      form.getByRole('button', { name: 'Cadastrar disciplina' }),
    )

    expect(
      await screen.findByText(
        'Operação realizada, mas a lista não foi atualizada',
      ),
    ).toBeInTheDocument()

    expect(postCalls).toBe(1)
    expect(postedBody).toEqual({
      nome: 'Direito Administrativo',
      ordem: 3,
    })
    expect(listCalls).toBe(3)

    // Antes da atualização, o formulário continua aberto com os
    // valores enviados — é a atualização que deve fechá-lo (B1).
    expect(
      screen.getByRole('form', {
        name: 'Formulário de cadastro de disciplina',
      }),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Atualizar lista' }))

    await waitFor(() => {
      expect(
        screen.queryByRole('form', {
          name: 'Formulário de cadastro de disciplina',
        }),
      ).not.toBeInTheDocument()
    })

    expect(await screen.findByText('Direito Administrativo')).toBeInTheDocument()
    expect(postCalls).toBe(1)
    expect(listCalls).toBe(4)
  })

  it('bloqueia mutações após DELETE 404 enquanto a atualização da lista termina em 404', async () => {
    let listCalls = 0
    let deleteCalls = 0

    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init.method ?? 'GET'

      if (url === listPath && method === 'GET') {
        listCalls += 1

        if (listCalls === 1) return jsonResponse(initialDisciplines)

        return jsonResponse(
          { message: 'O concurso selecionado não foi encontrado.' },
          404,
        )
      }

      if (url === `${listPath}/1` && method === 'DELETE') {
        deleteCalls += 1
        return jsonResponse(
          { message: 'Disciplina não encontrada.' },
          404,
        )
      }

      throw new Error(`fetch não esperado: ${method} ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    const onBack = vi.fn()

    render(<ContestDisciplinesPanel contest={contest} onBack={onBack} />)

    await screen.findByText('Direito Constitucional')

    fireEvent.click(screen.getAllByRole('button', { name: 'Excluir' })[0])
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Excluir disciplina',
      }),
    )

    expect(
      await screen.findByText('A lista pode estar desatualizada'),
    ).toBeInTheDocument()
    expect(screen.getByText('Direito Constitucional')).toBeInTheDocument()
    expect(listCalls).toBe(2)
    expect(deleteCalls).toBe(1)

    expect(
      screen.getByRole('button', { name: 'Cadastrar disciplina' }),
    ).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Editar' })[0]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Excluir' })[0]).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Voltar ao concurso' }),
    ).toBeEnabled()

    fireEvent.click(
      screen.getByRole('button', { name: 'Voltar ao concurso' }),
    )

    expect(onBack).toHaveBeenCalledTimes(1)
    expect(deleteCalls).toBe(1)
  })

  it('cadastra nova disciplina com exclusão incerta restaurada sem perder o aviso', async () => {
    sessionStorage.setItem(
      'cadernoatlas:uncertain-discipline-deletions',
      JSON.stringify([
        {
          concursoId: 10,
          disciplineId: 1,
          disciplineName: 'Direito Constitucional',
          ordem: 0,
          operation: 'delete',
          timestamp: Date.now(),
        },
      ]),
    )

    let postCalls = 0

    // A lista ainda mostra a disciplina fantasma (id 1) e outra
    // disciplina; o cadastro segue o fluxo normal e a lista final
    // inclui a nova disciplina, sem resolver a exclusão.
    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init.method ?? 'GET'

      if (url === listPath && method === 'GET') {
        return jsonResponse(
          postCalls > 0
            ? [
                initialDisciplines[0],
                initialDisciplines[1],
                createdDiscipline,
              ]
            : [initialDisciplines[0], initialDisciplines[1]],
        )
      }

      if (url === listPath && method === 'POST') {
        postCalls += 1
        return jsonResponse(createdDiscipline, 201)
      }

      throw new Error(`fetch não esperado: ${method} ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    const onBack = vi.fn()

    render(<ContestDisciplinesPanel contest={contest} onBack={onBack} />)

    expect(
      await screen.findByText(
        'Resultado da exclusão ainda não confirmado',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Cadastrar disciplina' }),
    ).toBeEnabled()
    expect(screen.getAllByRole('button', { name: 'Editar' })[0]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Excluir' })[0]).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Voltar ao concurso' }),
    ).toBeEnabled()

    fireEvent.click(
      screen.getByRole('button', { name: 'Cadastrar disciplina' }),
    )

    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()

    const form = within(
      screen.getByRole('form', {
        name: 'Formulário de cadastro de disciplina',
      }),
    )

    fireEvent.change(form.getByLabelText('Nome da disciplina'), {
      target: { value: 'Direito Administrativo' },
    })

    fireEvent.click(
      form.getByRole('button', { name: 'Cadastrar disciplina' }),
    )

    expect(
      await screen.findByText('Direito Administrativo'),
    ).toBeInTheDocument()
    expect(postCalls).toBe(1)
    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Editar' })[0]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Excluir' })[0]).toBeDisabled()

    const stored = JSON.parse(
      sessionStorage.getItem(
        'cadernoatlas:uncertain-discipline-deletions',
      ),
    )
    expect(stored).toEqual([
      expect.objectContaining({ concursoId: 10, disciplineId: 1 }),
    ])
  })
})
