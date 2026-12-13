import Panel from '../../../src/CadernoAtlas.Web/src/features/contest-topics/ContestTopicsPanel'
import { btn, formOf, mountPanelComponent } from '../contest-disciplines/contestTestHarness.jsx'
export const contest = { id: 10, nome: 'Concurso' }, discipline = { id: 2, concursoId: 10, nome: 'Constitucional', ordem: 0 }
export const CC = 'Controle de Constitucionalidade', DF = 'Direitos Fundamentais'
export const t = (id, topicoPaiId, descricao, ordem = 0, status = 'Pendente') => ({ id, disciplinaEditalId: 2, topicoPaiId, descricao, ordem, status })
export const topicos = [t(1, null, CC), t(2, 1, 'Controle concentrado'), t(3, 2, 'ADI'),
  t(4, 1, 'Controle difuso', 1), t(5, null, DF, 1), t(6, 5, 'Direitos individuais')]
const B = (prefixo) => (p) => btn(`${prefixo} ${p}`)
export const CADASTRAR = 'Cadastrar tópico', cadastrarBtn = () => btn(CADASTRAR), voltarBtn = () => btn('Voltar às disciplinas')
export const ed = B('Editar tópico'), ex = B('Excluir tópico'), add = B('Adicionar subtópico a')
export const consultarDel = B('Consultar novamente a exclusão de'), consultarEd = B('Consultar novamente a edição de')
export const usarAtuais = B('Usar dados atuais do servidor para'), reaplicar = B('Reaplicar minhas alterações em')
export const encerrar = B('Encerrar acompanhamento e liberar tópico')
export const createForm = () => formOf('Formulário de cadastro de tópico')
export const editForm = () => formOf('Formulário de edição de tópico')
export const pend = (id = 1) => ({ concursoId: 10, disciplinaId: 2, topicoId: id, descricao: topicos[id - 1].descricao, ordem: topicos[id - 1].ordem })
export const mountPanel = () => mountPanelComponent(Panel, { contest, discipline })
