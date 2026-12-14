export interface Caderno {
  id: number
  titulo: string
  descricao: string | null
  criadoEm: string
}

export interface CadernoRequest {
  titulo: string
  descricao: string | null
}

// Decisões explícitas sobre operações incertas, sempre confirmadas
// em modal antes de executar.
export type CadernoUncertainDecision =
  | 'accept-match'
  | 'stop-tracking'
  | 'keep-current'
  | 'reapply'
  | 'keep-notebook'
  | 'delete-again'

export interface SecaoCaderno {
  id: number
  cadernoId: number
  titulo: string
  criadoEm: string
  atualizadoEm: string
  quantidadeAnotacoes: number
}

export interface SecaoCadernoRequest {
  titulo: string
}

export interface AnotacaoCadernoResumo {
  id: number
  cadernoId: number
  secaoCadernoId: number
  titulo: string
  criadoEm: string
  atualizadoEm: string
}

export interface AnotacaoCaderno extends AnotacaoCadernoResumo {
  conteudoMarkdown: string
}

export interface AnotacaoCadernoRequest {
  titulo: string
  conteudoMarkdown: string
}

export type AnotacaoUncertainDecision =
  | 'accept-match'
  | 'stop-tracking'
  | 'keep-current'
  | 'reapply'
  | 'keep-note'
  | 'delete-again'

export type SecaoUncertainDecision =
  | 'accept-match'
  | 'stop-tracking'
  | 'keep-current'
  | 'reapply'
  | 'keep-section'
  | 'delete-again'
