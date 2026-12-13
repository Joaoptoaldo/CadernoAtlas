import Panel from '../../../src/CadernoAtlas.Web/src/features/contest-topics/ContestTopicsPanel'
import { btn, formOf, mountPanelComponent } from '../contest-disciplines/contestTestHarness.jsx'

// Fixtures/consultas painel × integração de tópicos. No painel os
// hooks são mockados (vi.mock do arquivo); na integração, reais.
export const contest = { id: 10, nome: 'Concurso' }
export const discipline = { id: 2, concursoId: 10, nome: 'Constitucional', ordem: 0 }
export const CC = 'Controle de Constitucionalidade'; export const DF = 'Direitos Fundamentais'
export const t = (id, topicoPaiId, descricao, ordem = 0, status = 'Pendente') =>
  ({ id, disciplinaEditalId: 2, topicoPaiId, descricao, ordem, status })
export const topicos = [t(1, null, CC, 0, 'Estudando'), t(2, 1, 'Controle concentrado', 0, 'Pendente'),
  t(3, 2, 'ADI', 0, 'Pendente'), t(4, 1, 'Controle difuso', 1, 'Revisar'),
  t(5, null, DF, 1, 'Estudado'), t(6, 5, 'Direitos individuais', 0, 'Pendente')]
export const CADASTRAR = 'Cadastrar tópico'
export const cadastrarBtn = () => btn(CADASTRAR); export const voltarBtn = () => btn('Voltar às disciplinas')
export const ed = (p) => btn(`Editar tópico ${p}`); export const ex = (p) => btn(`Excluir tópico ${p}`)
export const add = (p) => btn(`Adicionar subtópico a ${p}`)
export const consultarDel = (p) => btn(`Consultar novamente a exclusão de ${p}`)
export const consultarEd = (p) => btn(`Consultar novamente a edição de ${p}`)
export const usarAtuais = (p) => btn(`Usar dados atuais do servidor para ${p}`)
export const reaplicar = (p) => btn(`Reaplicar minhas alterações em ${p}`)
export const encerrar = (p) => btn(`Encerrar acompanhamento e liberar tópico ${p}`)
export const CREATE = 'Formulário de cadastro de tópico'; export const EDIT = 'Formulário de edição de tópico'
export const createForm = () => formOf(CREATE); export const editForm = () => formOf(EDIT)
export const pend = (id = 1) => ({ concursoId: 10, disciplinaId: 2, topicoId: id,
  descricao: topicos[id - 1].descricao, ordem: topicos[id - 1].ordem })
export const mountPanel = () => mountPanelComponent(Panel, { contest, discipline })
