import "server-only"
import { z } from "zod"

export const MANAGED_SYNTHETIC_BOUNDARY_VERSION = "m1a-synthetic-v1" as const
export const MANAGED_SYNTHETIC_FUNCTION_NAME = "coach_house_synthetic_probe" as const

const bindingSchema = z.strictObject({
  actorId: z.uuid(),
  organizationId: z.uuid(),
  conversationId: z.uuid(),
  configurationVersion: z.string().min(1).max(160),
  accessRevision: z.string().min(1).max(160),
  providerSessionId: z.string().min(1).max(200).nullable(),
})

export type ManagedDataBinding = z.infer<typeof bindingSchema>

/** Loaded by the server on EACH disclosure/continuation, never from the client,
 * model, cached permission snapshot or a connection owner's credentials.
 * configurationVersion pins P02's complete model/instructions/tool configuration.
 * accessRevision changes when the authoritative conversation/audience scope does.
 */
const authoritySchema = z.strictObject({
  binding: bindingSchema,
  accessAllowed: z.literal(true),
})
export type ManagedDataAuthority = z.infer<typeof authoritySchema>

const configurationSchema = z.strictObject({
  boundaryVersion: z.literal(MANAGED_SYNTHETIC_BOUNDARY_VERSION),
  dataClass: z.literal("synthetic"),
  environment: z.literal("none"),
  functionNames: z.tuple([z.literal(MANAGED_SYNTHETIC_FUNCTION_NAME)]),
})

const fixtureInputs = Object.freeze({
  "function-roundtrip": `Call ${MANAGED_SYNTHETIC_FUNCTION_NAME} with fixture "m1a-fixed-probe-v1". Report its returned value. This is a synthetic evaluation.`,
  "same-session-follow-up": "What value did the synthetic probe return in the previous turn? Do not call another tool.",
  cancellation: "Count upward from one in words until this synthetic evaluation is canceled. Do not call tools.",
})

const turnSchema = z.strictObject({
  binding: bindingSchema,
  configuration: configurationSchema,
  fixtureId: z.enum(["function-roundtrip", "same-session-follow-up", "cancellation"]),
})

export class ManagedDataBoundaryError extends Error {
  constructor() {
    // Do not echo rejected content, credentials, identities or validation details.
    super("Managed synthetic data boundary denied")
    this.name = "ManagedDataBoundaryError"
  }
}

/** Also use before returning saved provider items/results. A denied tool alone
 * cannot remove revoked context from a provider session. Stop-only cancellation
 * must use the adapter's separate ownership check and disclose no saved content.
 */
export function assertManagedSyntheticAccess(binding: unknown, currentAuthority: unknown): ManagedDataBinding {
  const candidate = bindingSchema.safeParse(binding)
  const authority = authoritySchema.safeParse(currentAuthority)
  if (!candidate.success || !authority.success) throw new ManagedDataBoundaryError()
  for (const key of Object.keys(candidate.data) as (keyof ManagedDataBinding)[]) {
    if (candidate.data[key] !== authority.data.binding[key]) throw new ManagedDataBoundaryError()
  }
  return candidate.data
}

/** Data preflight only, NOT spend/account/policy authorization or an SDK request.
 * The adapter must construct SDK input from this fixed text; it must not append
 * raw prompts, organization context, attachments, credentials or other tools.
 * No provider call or environment/account activation occurs here.
 */
export function prepareManagedSyntheticTurn(request: unknown, currentAuthority: unknown) {
  const parsed = turnSchema.safeParse(request)
  if (!parsed.success) throw new ManagedDataBoundaryError()
  const binding = assertManagedSyntheticAccess(parsed.data.binding, currentAuthority)
  if (parsed.data.fixtureId === "same-session-follow-up" && binding.providerSessionId === null) {
    throw new ManagedDataBoundaryError()
  }
  return {
    qualification: "data-boundary-only" as const,
    boundaryVersion: MANAGED_SYNTHETIC_BOUNDARY_VERSION,
    input: fixtureInputs[parsed.data.fixtureId],
    environment: "none" as const,
    functionNames: [MANAGED_SYNTHETIC_FUNCTION_NAME] as const,
  }
}

const probeSchema = z.strictObject({
  binding: bindingSchema,
  name: z.literal(MANAGED_SYNTHETIC_FUNCTION_NAME),
  arguments: z.strictObject({ fixture: z.literal("m1a-fixed-probe-v1") }),
})

/** Separate one-turn cancellation fixture; no tool capability or customer input. */
export function prepareManagedCancellationTurn(binding: ManagedDataBinding, authority: ManagedDataAuthority) {
  if (binding.configurationVersion !== "m1a-cancellation-requalification-v1" || binding.providerSessionId !== null)
    throw new ManagedDataBoundaryError()
  assertManagedSyntheticAccess(binding, authority)
  return fixtureInputs.cancellation
}

/** P02 must first match the current required action's session/turn/call identity.
 * Historical function-call items are not dispatch authority. This fixed handler
 * reads no customer source and has no database, network or accounting effect.
 */
export function executeManagedSyntheticProbe(request: unknown, currentAuthority: unknown) {
  const parsed = probeSchema.safeParse(request)
  if (!parsed.success) throw new ManagedDataBoundaryError()
  const binding = assertManagedSyntheticAccess(parsed.data.binding, currentAuthority)
  if (binding.providerSessionId === null) throw new ManagedDataBoundaryError()
  return { fixture: "m1a-fixed-probe-v1" as const, value: "synthetic-ok" as const }
}
