export type AiCreditLimit = { limit: number | null; used: number; reserved?: number; revision: string | null }
export type AiCreditLimits = {
  canManage: boolean
  resetsAt: string
  default?: { limit: number | null; revision: string | null }
  organization: AiCreditLimit
  members: Array<AiCreditLimit & { memberId: string; name: string }>
}
