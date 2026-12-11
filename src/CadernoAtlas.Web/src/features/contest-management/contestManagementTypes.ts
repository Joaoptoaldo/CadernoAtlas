export interface ConcursoOrigemExterna {
  codigoFonte: string
  identificadorExterno: string
  nomeFonte: string
  urlFonte: string | null
  urlOrigem: string | null
  urlEditalOuPaginaOficial: string | null
  licenca: string
  urlLicenca: string | null
  atribuicao: string
  dataReferenciaCatalogo: string | null
  catalogoAtualizadoEm: string | null
  importadoEmUtc: string
}

export interface ConcursoGerenciado {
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

export interface ConcursoGerenciadoRequest {
  nome: string
  orgao: string
  banca: string | null
  numeroEdital: string | null
  dataPublicacao: string | null
  dataProva: string | null
}