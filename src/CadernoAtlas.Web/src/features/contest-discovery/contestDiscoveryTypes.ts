export interface ConcursoDescoberto {
  identificadorExterno: string
  orgao: string
  esfera: string | null
  uf: string | null
  cidade: string | null
  banca: string | null
  vagas: number | null
  cadastroReserva: boolean
  salarioMinimo: number | null
  salarioMaximo: number | null
  taxaMinima: number | null
  taxaMaxima: number | null
  niveis: string[]
  dataInicioInscricoes: string | null
  dataFimInscricoes: string | null
  dataProva: string | null
  urlOrigem: string | null
  urlEditalOuPaginaOficial: string | null
  conferidoEm: string | null
}

export interface MetadadosConcursosDescobertos {
  fonte: string
  urlFonte: string | null
  licenca: string
  urlLicenca: string | null
  atribuicao: string
  dataReferencia: string | null
  atualizadoEm: string | null
  totalInformado: number
}

export interface ConcursosDescobertosResponse {
  metadados: MetadadosConcursosDescobertos
  pagina: number
  tamanhoPagina: number
  totalFiltrado: number
  totalPaginas: number
  concursos: ConcursoDescoberto[]
}

export type EscolaridadeConcurso =
  | ''
  | 'fundamental'
  | 'medio'
  | 'tecnico'
  | 'superior'

export interface ContestDiscoveryFilters {
  termo: string
  uf: string
  banca: string
  escolaridade: EscolaridadeConcurso
}

export type ContestDiscoveryLoadState =
  | { status: 'idle' | 'loading'; data: null; error: null }
  | { status: 'success'; data: ConcursosDescobertosResponse; error: null }
  | { status: 'error' | 'unavailable'; data: null; error: string }

export const initialContestDiscoveryFilters: ContestDiscoveryFilters = {
  termo: '',
  uf: '',
  banca: '',
  escolaridade: '',
}

export const contestDiscoveryPageSize = 20
