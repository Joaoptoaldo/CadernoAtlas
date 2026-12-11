export interface ImportarConcursoDescobertoRequest {
  nome: string
  orgao: string
  banca: string | null
  numeroEdital: string | null
  dataPublicacao: string | null
  dataProva: string | null
}

export interface ConcursoOrigemExterna {
  codigoFonte: string
  identificadorExterno: string
}

export interface ConcursoResponse {
  id: number
  nome: string
  orgao: string
  banca: string | null
  numeroEdital: string | null
  dataPublicacao: string | null
  dataProva: string | null
  criadoEm: string
  origensExternas: ConcursoOrigemExterna[]
}

export type ContestImportState =
  | { status: 'idle' }
  | { status: 'submitting'; identificadorExterno: string }
  | { status: 'success'; concurso: ConcursoResponse }
  | { status: 'already-imported'; concurso: ConcursoResponse }
  | { status: 'reconciled'; concurso: ConcursoResponse }
  | {
      status: 'validation-error' | 'not-found' | 'conflict' | 'error'
      identificadorExterno: string
      message: string
      reconciliationError?: string
    }
  | {
      status: 'uncertain'
      identificadorExterno: string
      message: string
      reconciliationSource: 'conflict' | 'unknown'
      reconciliationError?: string
    }
