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
