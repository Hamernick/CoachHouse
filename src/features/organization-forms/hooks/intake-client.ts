"use client"
import type { FormIntakeCommand } from "../lib"
import type { FormSourceLifecycleCommand } from "../lib/form-source"

export class IntakeRequestError extends Error {
  constructor(message: string, public readonly uncertain: boolean, public readonly status = 503) { super(message) }
}
export async function sendFormCommand(command: FormIntakeCommand | FormSourceLifecycleCommand): Promise<unknown> {
  try {
    const response = await fetch("/api/public/forms/intake", { method: "POST", credentials: "same-origin",
      cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command),
      signal: AbortSignal.timeout(15_000) })
    const result: unknown = await response.json()
    if (!result || typeof result !== "object") throw new Error("Invalid reply")
    if (!response.ok) {
      if (!("error" in result) || typeof result.error !== "string" || !("uncertain" in result) || typeof result.uncertain !== "boolean") throw new Error("Invalid reply")
      throw new IntakeRequestError(result.error, result.uncertain, response.status)
    }
    if (!("value" in result)) throw new Error("Invalid reply")
    return result.value
  } catch (error) {
    if (error instanceof IntakeRequestError) throw error
    // A lost reply cannot establish that a mutation failed. All domain mutations
    // carry an operation ID (submissions carry their own durable response ID).
    // Preserve that exact request; authenticated HTTP conflicts/denials above
    // remain certain and take their existing review/access recovery paths.
    throw new IntakeRequestError("Unable to confirm. Retry the same request.", command.action === "submit" || "operationId" in command)
  }
}
