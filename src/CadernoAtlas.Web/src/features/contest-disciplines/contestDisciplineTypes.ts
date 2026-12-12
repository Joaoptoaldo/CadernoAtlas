export interface ConcursoDisciplina {
  id: number
  concursoId: number
  nome: string
  ordem: number
}

export interface ConcursoDisciplinaRequest {
  nome: string
  ordem: number
}
