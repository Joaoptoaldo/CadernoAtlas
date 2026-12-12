export type StatusTopicoEdital =
  | 'Pendente'
  | 'Estudando'
  | 'Estudado'
  | 'Revisar'

export interface ConcursoTopico {
  id: number
  disciplinaEditalId: number
  topicoPaiId: number | null
  descricao: string
  ordem: number
  status: StatusTopicoEdital
}

export interface ConcursoTopicoRequest {
  descricao: string
  ordem: number
  topicoPaiId: number | null
  status: StatusTopicoEdital
}
