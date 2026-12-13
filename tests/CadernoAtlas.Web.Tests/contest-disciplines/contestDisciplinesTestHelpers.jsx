import Panel from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/ContestDisciplinesPanel'
import { btn, btns, formOf, mountPanelComponent, setField } from './contestTestHarness.jsx'
export const d = (id, nome, ordem) => ({ id, concursoId: 10, nome, ordem }),
  DC = d(1, 'Constitucional', 0), LP = d(2, 'Português', 1), RL = d(3, 'Lógico', 2),
  disciplinas = [DC, LP, RL], requestedDC = { nome: 'Constitucional Atualizado', ordem: 5 },
  CADASTRAR = 'Cadastrar disciplina', cadastrarBtn = () => btn(CADASTRAR),
  voltarBtn = () => btn('Voltar ao concurso'), fbtn = (f, n) => f.getByRole('button', { name: n }),
  ed = (i) => btns(/^Editar disciplina /)[i], ex = (i) => btns(/^Excluir disciplina /)[i],
  CREATE_FORM = 'Formulário de cadastro de disciplina',
  createForm = () => formOf(CREATE_FORM), editForm = () => formOf('Formulário de edição de disciplina'),
  setNome = (f, v) => setField(f, 'Nome da disciplina', v),
  MANTER = `Manter disciplina ${DC.nome} e liberar edição`,
  EXCLUIR_NOV = `Excluir novamente a disciplina ${DC.nome}`,
  USAR = `Usar dados atuais de ${DC.nome}`, REAPLICAR = `Reaplicar alterações de ${DC.nome}`,
  consultarDel = (nome = DC.nome) => btn(`Consultar novamente a exclusão de ${nome}`),
  consultarEd = () => btn(`Consultar novamente a edição de ${DC.nome}`),
  manter = () => btn(MANTER), excluirNov = () => btn(EXCLUIR_NOV),
  usarAtuais = () => btn(USAR), reaplicar = () => btn(REAPLICAR),
  mountPanel = () => mountPanelComponent(Panel, { contest: { id: 10, nome: 'Concurso' } })
