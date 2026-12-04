import "server-only"
import type { ManagedNormalChatInput } from "../managed-types"
import type { ManagedQuestionWorkLease } from "../managed-conversation-types"

export type ManagedTurnBinding = { sessionId: string | null; rootTurnId: string | null; requestId: string | null }

export function questionWorkTimeout(work: ManagedQuestionWorkLease) {
  const remaining = Math.min(work.remainingMilliseconds, Date.parse(work.deadlineAt) - Date.now(), Date.parse(work.humanDeadlineAt) - Date.now())
  if (!Number.isFinite(remaining) || remaining <= 0 || work.remainingMilliseconds > 120000) throw new Error("Managed question work expired")
  return remaining
}

export function managedTurnAuthority(input: ManagedNormalChatInput, binding: ManagedTurnBinding, work: () => ManagedQuestionWorkLease | undefined) {
  const identity = { ...input.port.identity }
  return async () => {
    if (input.publicGrantPlan) await input.publicGrantPlan.verify()
    const authority = await input.port.readAuthority()
    if (authority.state !== "authorized" || Object.entries(identity).some(([key, value]) => authority.identity[key as keyof typeof identity] !== value)
      || authority.identity.configurationHash !== input.configuration.configurationHash || (binding.sessionId && authority.providerSessionId !== binding.sessionId)
      || (binding.rootTurnId && authority.rootTurnId !== binding.rootTurnId)) throw new Error("Managed chat authority changed")
    const lease = work()
    if (lease) {
      const current = await input.port.questions?.readWork()
      if (current?.state !== "known" || current.phase !== "active" || !current.work || current.work.segmentId !== lease.segmentId
        || current.work.deadlineAt !== lease.deadlineAt || current.work.humanDeadlineAt !== lease.humanDeadlineAt
        || current.work.remainingMilliseconds > lease.remainingMilliseconds) throw new Error("Managed question work changed")
      questionWorkTimeout(current.work)
    }
    return authority
  }
}
