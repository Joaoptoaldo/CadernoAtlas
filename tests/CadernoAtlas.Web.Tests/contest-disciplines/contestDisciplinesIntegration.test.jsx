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

function seedUncertainDeletions(ids) {
  sessionStorage.setItem(
    'cadernoatlas:uncertain-discipline-deletions',
    JSON.stringify(
      ids.map((id) => ({
        concursoId: 10,
        disciplineId: id,
        disciplineName: initialDisciplines[id - 1].nome,
        ordem: initialDisciplines[id - 1].ordem,
        operation: 'delete',
        timestamp: Date.now(),
      })),
    ),
  )
}

function readStoredDeletions() {
  const stored = sessionStorage.getItem(
    'cadernoatlas:uncertain-discipline-deletions',
  )

  return stored ? JSON.parse(stored) : []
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
    expect(screen.getAllByRole('button', { name: 'Editar' })[1]).toBeEnabled()
    expect(screen.getAllByRole('button', { name: 'Excluir' })[1]).toBeEnabled()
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

  it('edita outra disciplina com exclusão incerta restaurada e preserva a pendência', async () => {
    seedUncertainDeletions([1])

    let putCalls = 0
    const updated = {
      id: 2,
      concursoId: 10,
      nome: 'Língua Portuguesa Atualizada',
      ordem: 1,
    }

    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init.method ?? 'GET'

      if (url === listPath && method === 'GET') {
        return jsonResponse(
          putCalls > 0
            ? [initialDisciplines[0], updated, initialDisciplines[2]]
            : initialDisciplines,
        )
      }

      if (url === `${listPath}/2` && method === 'PUT') {
        putCalls += 1
        return jsonResponse(updated)
      }

      throw new Error(`fetch não esperado: ${method} ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)
    render(<ContestDisciplinesPanel contest={contest} onBack={vi.fn()} />)

    expect(
      await screen.findByText(
        'Resultado da exclusão ainda não confirmado',
      ),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Editar' })[0]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Editar' })[1]).toBeEnabled()

    fireEvent.click(screen.getAllByRole('button', { name: 'Editar' })[1])

    const form = within(
      screen.getByRole('form', {
        name: 'Formulário de edição de disciplina',
      }),
    )

    fireEvent.change(form.getByLabelText('Nome da disciplina'), {
      target: { value: 'Língua Portuguesa Atualizada' },
    })
    fireEvent.click(form.getByRole('button', { name: 'Salvar alterações' }))

    expect(
      await screen.findByText('Língua Portuguesa Atualizada'),
    ).toBeInTheDocument()
    expect(putCalls).toBe(1)
    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(readStoredDeletions()).toEqual([
      expect.objectContaining({ disciplineId: 1 }),
    ])
  })

  it('exclui outra disciplina e mantém somente a pendência original', async () => {
    seedUncertainDeletions([1])

    let deleteCalls = 0

    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init.method ?? 'GET'

      if (url === listPath && method === 'GET') {
        return jsonResponse(
          deleteCalls > 0
            ? [initialDisciplines[0], initialDisciplines[1]]
            : initialDisciplines,
        )
      }

      if (url === `${listPath}/3` && method === 'DELETE') {
        deleteCalls += 1
        return jsonResponse(null, 204)
      }

      throw new Error(`fetch não esperado: ${method} ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)
    render(<ContestDisciplinesPanel contest={contest} onBack={vi.fn()} />)

    await screen.findByText('Raciocínio Lógico')
    expect(screen.getAllByRole('button', { name: 'Excluir' })[0]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Excluir' })[2]).toBeEnabled()

    fireEvent.click(screen.getAllByRole('button', { name: 'Excluir' })[2])
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Excluir disciplina',
      }),
    )

    await waitFor(() => {
      expect(
        screen.queryByText('Raciocínio Lógico'),
      ).not.toBeInTheDocument()
    })

    expect(deleteCalls).toBe(1)
    expect(
      screen.getByText('Resultado da exclusão ainda não confirmado'),
    ).toBeInTheDocument()
    expect(readStoredDeletions()).toEqual([
      expect.objectContaining({ disciplineId: 1 }),
    ])
  })

  it('mantém a disciplina após GET 200 com confirmação e nova consulta', async () => {
    seedUncertainDeletions([1])

    let individualCalls = 0

    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init.method ?? 'GET'

      if (url === listPath && method === 'GET') {
        return jsonResponse(initialDisciplines)
      }

      if (url === `${listPath}/1` && method === 'GET') {
        individualCalls += 1
        return jsonResponse(initialDisciplines[0])
      }

      throw new Error(`fetch não esperado: ${method} ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)
    render(<ContestDisciplinesPanel contest={contest} onBack={vi.fn()} />)

    await screen.findByText(
      'Resultado da exclusão ainda não confirmado',
    )

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direito Constitucional',
      }),
    )

    expect(
      await screen.findByRole('button', {
        name: 'Manter disciplina Direito Constitucional e liberar edição',
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/ela existe no momento da consulta/i),
    ).toBeInTheDocument()
    expect(readStoredDeletions()).toHaveLength(1)

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Manter disciplina Direito Constitucional e liberar edição',
      }),
    )
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Manter disciplina',
      }),
    )

    await waitFor(() => {
      expect(
        screen.queryByText(
          'Resultado da exclusão ainda não confirmado',
        ),
      ).not.toBeInTheDocument()
    })

    expect(individualCalls).toBe(2)
    expect(readStoredDeletions()).toEqual([])
    // A lista é atualizada após a resolução; os botões liberam quando
    // a consulta termina.
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Editar' })[0]).toBeEnabled()
    })
    expect(screen.getAllByRole('button', { name: 'Excluir' })[0]).toBeEnabled()
  })

  it('exclui novamente após GET 200 com reconfirmação e um único DELETE adicional', async () => {
    seedUncertainDeletions([1])

    let deleteCalls = 0
    let individualCalls = 0

    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init.method ?? 'GET'

      if (url === listPath && method === 'GET') {
        return jsonResponse(
          deleteCalls > 0
            ? [initialDisciplines[1], initialDisciplines[2]]
            : initialDisciplines,
        )
      }

      if (url === `${listPath}/1` && method === 'GET') {
        individualCalls += 1
        return jsonResponse(initialDisciplines[0])
      }

      if (url === `${listPath}/1` && method === 'DELETE') {
        deleteCalls += 1
        return jsonResponse(null, 204)
      }

      throw new Error(`fetch não esperado: ${method} ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)
    render(<ContestDisciplinesPanel contest={contest} onBack={vi.fn()} />)

    await screen.findByText(
      'Resultado da exclusão ainda não confirmado',
    )

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direito Constitucional',
      }),
    )

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Excluir novamente a disciplina Direito Constitucional',
      }),
    )
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Excluir novamente',
      }),
    )

    await waitFor(() => {
      expect(
        screen.queryByText('Direito Constitucional'),
      ).not.toBeInTheDocument()
    })

    expect(deleteCalls).toBe(1)
    // Consulta inicial + reconfirmação antes do DELETE.
    expect(individualCalls).toBe(2)
    expect(readStoredDeletions()).toEqual([])
  })

  it('mantém a pendência quando a nova tentativa de exclusão é incerta', async () => {
    seedUncertainDeletions([1])

    let deleteCalls = 0

    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init.method ?? 'GET'

      if (url === listPath && method === 'GET') {
        return jsonResponse(initialDisciplines)
      }

      if (url === `${listPath}/1` && method === 'GET') {
        return jsonResponse(initialDisciplines[0])
      }

      if (url === `${listPath}/1` && method === 'DELETE') {
        deleteCalls += 1
        throw new TypeError('Failed to fetch')
      }

      throw new Error(`fetch não esperado: ${method} ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)
    render(<ContestDisciplinesPanel contest={contest} onBack={vi.fn()} />)

    await screen.findByText(
      'Resultado da exclusão ainda não confirmado',
    )

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direito Constitucional',
      }),
    )
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Excluir novamente a disciplina Direito Constitucional',
      }),
    )
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Excluir novamente',
      }),
    )

    expect(
      await screen.findByText(
        /não foi possível confirmar o resultado da nova tentativa/i,
      ),
    ).toBeInTheDocument()

    expect(deleteCalls).toBe(1)
    expect(readStoredDeletions()).toHaveLength(1)
    // Sem 'exists' atual, as opções somem até consultar de novo.
    expect(
      screen.queryByRole('button', {
        name: 'Excluir novamente a disciplina Direito Constitucional',
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direito Constitucional',
      }),
    ).toBeEnabled()
  })

  it('resolve uma de duas pendências e mantém a outra protegida', async () => {
    seedUncertainDeletions([1, 2])

    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init.method ?? 'GET'

      if (url === listPath && method === 'GET') {
        return jsonResponse(initialDisciplines)
      }

      if (url === `${listPath}/1` && method === 'GET') {
        return jsonResponse(initialDisciplines[0])
      }

      throw new Error(`fetch não esperado: ${method} ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)
    render(<ContestDisciplinesPanel contest={contest} onBack={vi.fn()} />)

    expect(
      await screen.findAllByText(
        'Resultado da exclusão ainda não confirmado',
      ),
    ).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Editar' })[0]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Editar' })[1]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Editar' })[2]).toBeEnabled()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direito Constitucional',
      }),
    )
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Manter disciplina Direito Constitucional e liberar edição',
      }),
    )
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Manter disciplina',
      }),
    )

    await waitFor(() => {
      expect(
        screen.getAllByText(
          'Resultado da exclusão ainda não confirmado',
        ),
      ).toHaveLength(1)
    })

    expect(
      screen.getByText(/Exclusão de “Língua Portuguesa” não confirmada/),
    ).toBeInTheDocument()
    expect(readStoredDeletions()).toEqual([
      expect.objectContaining({ disciplineId: 2 }),
    ])
    // A lista é atualizada após a resolução; os botões liberam quando
    // a consulta termina.
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Editar' })[0]).toBeEnabled()
    })
    expect(screen.getAllByRole('button', { name: 'Editar' })[1]).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Editar' })[2]).toBeEnabled()
  })
  it('resolução da exclusão espera a atualização da lista após cadastro com sync-failed e não duplica o cadastro', async () => {
    seedUncertainDeletions([1])

    let listCalls = 0
    let postCalls = 0
    let deleteCalls = 0
    let individualCalls = 0

    // GET lista: 1 carregamento, 2 consulta inicial do cadastro,
    // 3 conferência após o POST (falha), 4 em diante lista com a
    // disciplina criada (e sem a excluída, após o DELETE).
    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init.method ?? 'GET'

      if (url === listPath && method === 'GET') {
        listCalls += 1

        if (listCalls === 3) {
          throw new TypeError('Failed to fetch')
        }

        if (listCalls >= 4) {
          return jsonResponse(
            deleteCalls > 0
              ? [initialDisciplines[1], initialDisciplines[2], createdDiscipline]
              : [...initialDisciplines, createdDiscipline],
          )
        }

        return jsonResponse(initialDisciplines)
      }

      if (url === listPath && method === 'POST') {
        postCalls += 1
        return jsonResponse(createdDiscipline, 201)
      }

      if (url === `${listPath}/1` && method === 'GET') {
        individualCalls += 1
        return jsonResponse(initialDisciplines[0])
      }

      if (url === `${listPath}/1` && method === 'DELETE') {
        deleteCalls += 1
        return jsonResponse(null, 204)
      }

      throw new Error(`fetch não esperado: ${method} ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)
    render(<ContestDisciplinesPanel contest={contest} onBack={vi.fn()} />)

    await screen.findByText(
      'Resultado da exclusão ainda não confirmado',
    )

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direito Constitucional',
      }),
    )

    expect(
      await screen.findByRole('button', {
        name: 'Excluir novamente a disciplina Direito Constitucional',
      }),
    ).toBeEnabled()
    expect(individualCalls).toBe(1)

    // Cadastra outra disciplina; o POST confirma, mas a lista não
    // atualiza: sync-failed com o formulário aberto e bloqueado.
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

    // Com sync-failed ativo, decidir a exclusão está bloqueado e o
    // formulário segue bloqueado com os valores: nada reabilita o
    // reenvio do cadastro já confirmado.
    expect(
      screen.getByRole('button', {
        name: 'Manter disciplina Direito Constitucional e liberar edição',
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Excluir novamente a disciplina Direito Constitucional',
      }),
    ).toBeDisabled()
    expect(
      form.getByRole('button', { name: 'Cadastrar disciplina' }),
    ).toBeDisabled()
    expect(deleteCalls).toBe(0)

    // Consultar continua liberado e não apaga o aviso global.
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Consultar novamente a exclusão de Direito Constitucional',
      }),
    )

    await waitFor(() => {
      expect(individualCalls).toBe(2)
    })
    expect(
      screen.getByText(
        'Operação realizada, mas a lista não foi atualizada',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'Excluir novamente a disciplina Direito Constitucional',
      }),
    ).toBeDisabled()

    // Atualizar a lista fecha o formulário sem repetir o POST e
    // libera a resolução da exclusão.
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

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: 'Excluir novamente a disciplina Direito Constitucional',
        }),
      ).toBeEnabled()
    })

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Excluir novamente a disciplina Direito Constitucional',
      }),
    )
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Excluir novamente',
      }),
    )

    await waitFor(() => {
      expect(
        screen.queryByText(
          'Resultado da exclusão ainda não confirmado',
        ),
      ).not.toBeInTheDocument()
    })

    expect(deleteCalls).toBe(1)
    // Consulta + consulta durante o sync-failed + reconfirmação.
    expect(individualCalls).toBe(3)
    expect(postCalls).toBe(1)
    expect(readStoredDeletions()).toEqual([])
  })

})
