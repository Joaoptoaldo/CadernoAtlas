import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  useContestDisciplines: vi.fn(),
  useContestDisciplineMutations: vi.fn(),
  useContestTopics: vi.fn(),
  useContestTopicMutations: vi.fn(),
}))

vi.mock(
  '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplines',
  () => ({
    useContestDisciplines: mocks.useContestDisciplines,
  }),
)

vi.mock(
  '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/useContestDisciplineMutations',
  () => ({
    useContestDisciplineMutations: mocks.useContestDisciplineMutations,
  }),
)

vi.mock(
  '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopics',
  () => ({
    useContestTopics: mocks.useContestTopics,
  }),
)

vi.mock(
  '../../../src/CadernoAtlas.Web/src/features/contest-topics/useContestTopicMutations',
  () => ({
    useContestTopicMutations: mocks.useContestTopicMutations,
  }),
)

import ContestDisciplinesPanel from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/ContestDisciplinesPanel'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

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

const disciplinas = [
  { id: 1, concursoId: 10, nome: 'Direito Constitucional', ordem: 0 },
  { id: 2, concursoId: 10, nome: 'Língua Portuguesa', ordem: 1 },
]

function idleMutations(overrides = {}) {
  return {
    state: { status: 'idle' },
    isSubmitting: false,
    isReconciling: false,
    uncertainDeletions: [],
    deleteReconciliationResults: {},
    deleteResolutionInProgress: null,
    unverifiedDeletionIds: [],
    uncertainEdits: [],
    isDeletePersistenceUnavailable: false,
    isEditPersistenceUnavailable: false,
    isReleasingDeleteTracking: false,
    editReconciliationResults: {},
    editResolutionInProgress: null,
    reset: vi.fn(),
    reconcile: vi.fn().mockResolvedValue(null),
    acceptPossibleMatch: vi.fn().mockReturnValue(null),
    ...overrides,
  }
}

function renderDisciplinesPanel({ listState, disciplineMutations } = {}) {
  const onBack = vi.fn()

  mocks.useContestDisciplines.mockReturnValue({
    state: listState ?? { status: 'success', data: disciplinas, error: null },
    retry: vi.fn(),
  })
  mocks.useContestDisciplineMutations.mockReturnValue(
    idleMutations({
      createDiscipline: vi.fn().mockResolvedValue(undefined),
      updateDiscipline: vi.fn().mockResolvedValue(undefined),
      deleteDiscipline: vi.fn().mockResolvedValue(undefined),
      ...disciplineMutations,
    }),
  )
  mocks.useContestTopics.mockReturnValue({
    state: { status: 'success', data: [], error: null },
    retry: vi.fn(),
  })
  mocks.useContestTopicMutations.mockReturnValue(
    idleMutations({
      createTopic: vi.fn().mockResolvedValue(undefined),
      updateTopic: vi.fn().mockResolvedValue(undefined),
      deleteTopic: vi.fn().mockResolvedValue(undefined),
      reconcileDelete: vi.fn().mockResolvedValue({ status: 'deleted' }),
      reconcileEdit: vi.fn().mockResolvedValue({ status: 'missing' }),
    releaseDeleteTracking: vi.fn(),
    }),
  )

  render(<ContestDisciplinesPanel contest={contest} onBack={onBack} />)

  return { onBack }
}

describe('ContestDisciplinesPanel — navegação para tópicos', () => {
  it('abre a sub-visão de tópicos da disciplina selecionada', () => {
    renderDisciplinesPanel()

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Gerenciar tópicos' })[1],
    )

    expect(
      screen.getByRole('heading', { name: 'Tópicos do edital' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Língua Portuguesa')).toBeInTheDocument()
    expect(mocks.useContestTopics).toHaveBeenCalledWith({
      concursoId: 10,
      disciplinaId: 2,
      active: true,
    })

    // A lista de disciplinas é substituída pela sub-visão.
    expect(
      screen.queryByRole('heading', { name: 'Disciplinas do edital' }),
    ).not.toBeInTheDocument()
  })

  it('volta à lista de disciplinas do mesmo concurso sem sair do contexto', () => {
    const { onBack } = renderDisciplinesPanel()

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Gerenciar tópicos' })[0],
    )

    expect(
      screen.getByRole('heading', { name: 'Tópicos do edital' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Direito Constitucional')).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', { name: 'Voltar às disciplinas' }),
    )

    expect(
      screen.getByRole('heading', { name: 'Disciplinas do edital' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Direito Constitucional')).toBeInTheDocument()
    expect(screen.getByText('Língua Portuguesa')).toBeInTheDocument()
    expect(screen.getByText('Concurso Nacional Unificado')).toBeInTheDocument()

    // Voltar às disciplinas não é voltar ao concurso.
    expect(onBack).not.toHaveBeenCalled()
  })

  it('bloqueia os tópicos só da disciplina com exclusão incerta', () => {
    renderDisciplinesPanel({
      disciplineMutations: {
        uncertainDeletions: [
          {
            concursoId: 10,
            disciplineId: 1,
            disciplineName: 'Direito Constitucional',
            ordem: 0,
          },
        ],
      },
    })

    const [constitucional, portugues] = screen.getAllByRole('button', {
      name: 'Gerenciar tópicos',
    })

    // A cascata de um DELETE pendente apagaria os tópicos desta
    // disciplina; a outra continua acessível.
    expect(constitucional).toBeDisabled()
    expect(portugues).toBeEnabled()
  })

  it('não bloqueia os tópicos por edição incerta da disciplina', () => {
    renderDisciplinesPanel({
      disciplineMutations: {
        uncertainEdits: [
          {
            concursoId: 10,
            disciplineId: 1,
            disciplineName: 'Direito Constitucional',
            requested: { nome: 'Direito Constitucional II', ordem: 0 },
          },
        ],
      },
    })

    for (const button of screen.getAllByRole('button', {
      name: 'Gerenciar tópicos',
    })) {
      expect(button).toBeEnabled()
    }
  })

  it('não abre tópicos com aviso de não encontrado ativo', () => {
    renderDisciplinesPanel({
      disciplineMutations: {
        state: { status: 'not-found', message: 'Disciplina não encontrada.' },
      },
    })

    for (const button of screen.getAllByRole('button', {
      name: 'Gerenciar tópicos',
    })) {
      expect(button).toBeDisabled()
    }
  })

  it('não abre tópicos enquanto a lista de disciplinas não está pronta', () => {
    renderDisciplinesPanel({
      listState: { status: 'loading', data: disciplinas, error: null },
    })

    for (const button of screen.getAllByRole('button', {
      name: 'Gerenciar tópicos',
    })) {
      expect(button).toBeDisabled()
    }
  })
})
