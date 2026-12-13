import Panel from '../../../src/CadernoAtlas.Web/src/features/contest-disciplines/ContestDisciplinesPanel'
import { btn, btns, formOf, mountPanelComponent, setField } from './contestTestHarness.jsx'

// Fixtures/consultas painel × integração de disciplinas.
export const d = (id, nome, ordem) => ({ id, concursoId: 10, nome, ordem })
export const DC = d(1, 'Constitucional', 0); export const LP = d(2, 'Português', 1); export const RL = d(3, 'Lógico', 2)
export const disciplinas = [DC, LP, RL]
export const requestedDC = { nome: 'Constitucional Atualizado', ordem: 5 }
export const CADASTRAR = 'Cadastrar disciplina'
export const cadastrarBtn = () => btn(CADASTRAR); export const voltarBtn = () => btn('Voltar ao concurso')
export const fbtn = (form, name) => form.getByRole('button', { name })
export const ed = (i) => btns(/^Editar disciplina /)[i]; export const ex = (i) => btns(/^Excluir disciplina /)[i]
export const CREATE_FORM = 'Formulário de cadastro de disciplina'; export const EDIT_FORM = 'Formulário de edição de disciplina'
export const createForm = () => formOf(CREATE_FORM); export const editForm = () => formOf(EDIT_FORM)
export const setNome = (form, v) => setField(form, 'Nome da disciplina', v)
export const MANTER = `Manter disciplina ${DC.nome} e liberar edição`
export const EXCLUIR_NOV = `Excluir novamente a disciplina ${DC.nome}`
export const USAR = `Usar dados atuais de ${DC.nome}`; export const REAPLICAR = `Reaplicar alterações de ${DC.nome}`
export const consultarDel = (nome = DC.nome) => btn(`Consultar novamente a exclusão de ${nome}`)
export const consultarEd = () => btn(`Consultar novamente a edição de ${DC.nome}`)
export const manter = () => btn(MANTER); export const excluirNov = () => btn(EXCLUIR_NOV)
export const usarAtuais = () => btn(USAR); export const reaplicar = () => btn(REAPLICAR)
export const mountPanel = () => mountPanelComponent(Panel, { contest: { id: 10, nome: 'Concurso' } })
