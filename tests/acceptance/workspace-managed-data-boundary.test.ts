import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import {
  assertManagedSyntheticAccess,
  executeManagedSyntheticProbe,
  MANAGED_SYNTHETIC_BOUNDARY_VERSION,
  MANAGED_SYNTHETIC_FUNCTION_NAME,
  ManagedDataBoundaryError,
  prepareManagedSyntheticTurn,
  type ManagedDataBinding,
} from "@/features/workspace-ai/server/managed-data-boundary"

const binding: ManagedDataBinding = {
  actorId: "a7100000-0000-4000-8000-000000000001",
  organizationId: "a7100000-0000-4000-8000-000000000002",
  conversationId: "a7100000-0000-4000-8000-000000000003",
  configurationVersion: "p02-fixture-config-v1",
  accessRevision: "scope-v1",
  providerSessionId: "sess_synthetic_fixture",
}
const authority = () => ({ binding: { ...binding }, accessAllowed: true })
const turn = () => ({
  binding: { ...binding },
  configuration: {
    boundaryVersion: MANAGED_SYNTHETIC_BOUNDARY_VERSION,
    dataClass: "synthetic",
    environment: "none",
    functionNames: [MANAGED_SYNTHETIC_FUNCTION_NAME],
  },
  fixtureId: "function-roundtrip",
})
const probe = () => ({
  binding: { ...binding },
  name: MANAGED_SYNTHETIC_FUNCTION_NAME,
  arguments: { fixture: "m1a-fixed-probe-v1" },
})

describe("managed M1a synthetic data boundary", () => {
  it("prepares a fixed prompt without sending identity or claiming dispatch permission", () => {
    const result = prepareManagedSyntheticTurn(turn(), authority())
    expect(result.qualification).toBe("data-boundary-only")
    expect(result.environment).toBe("none")
    expect(result.functionNames).toEqual([MANAGED_SYNTHETIC_FUNCTION_NAME])
    expect(result.input).toContain('fixture "m1a-fixed-probe-v1"')
    expect(JSON.stringify(result)).not.toContain(binding.actorId)
    expect(JSON.stringify(result)).not.toContain(binding.providerSessionId)
    expect(result).not.toHaveProperty("dispatchAuthorized")
  })

  it("permits a new synthetic session but requires a bound session for follow-up", () => {
    const initial = { ...binding, providerSessionId: null }
    const current = { binding: initial, accessAllowed: true }
    expect(prepareManagedSyntheticTurn({ ...turn(), binding: initial }, current).input).toContain("Call")
    expect(() => prepareManagedSyntheticTurn({ ...turn(), binding: initial, fixtureId: "same-session-follow-up" }, current)).toThrow(ManagedDataBoundaryError)
    expect(prepareManagedSyntheticTurn({ ...turn(), fixtureId: "same-session-follow-up" }, authority()).input).toContain("previous turn")
    expect(prepareManagedSyntheticTurn({ ...turn(), fixtureId: "cancellation" }, authority()).input).toContain("canceled")
  })

  it.each(["actorId", "organizationId", "conversationId", "configurationVersion", "accessRevision", "providerSessionId"] as const)("rejects changed %s on input, history access and function execution", (key) => {
    const changed = { ...binding, [key]: key.endsWith("Id") && key !== "providerSessionId"
      ? "a7100000-0000-4000-8000-000000000099" : "changed" }
    const current = { binding: changed, accessAllowed: true }
    expect(() => prepareManagedSyntheticTurn(turn(), current)).toThrow(ManagedDataBoundaryError)
    expect(() => assertManagedSyntheticAccess(binding, current)).toThrow(ManagedDataBoundaryError)
    expect(() => executeManagedSyntheticProbe(probe(), current)).toThrow(ManagedDataBoundaryError)
  })

  it.each([false, undefined, "true", null])("rejects revoked/missing authority (%s) after earlier success", (accessAllowed) => {
    prepareManagedSyntheticTurn(turn(), authority())
    const current = { binding, accessAllowed }
    expect(() => prepareManagedSyntheticTurn(turn(), current)).toThrow(ManagedDataBoundaryError)
    expect(() => assertManagedSyntheticAccess(binding, current)).toThrow(ManagedDataBoundaryError)
    expect(() => executeManagedSyntheticProbe(probe(), current)).toThrow(ManagedDataBoundaryError)
  })

  it.each(["input", "prompt", "attachments", "sources", "credentials", "metadata", "history"])("rejects injected %s instead of stripping it", (field) => {
    expect(() => prepareManagedSyntheticTurn({ ...turn(), [field]: "private-content" }, authority())).toThrow(ManagedDataBoundaryError)
  })

  it.each([
    { dataClass: "customer" },
    { environment: "openai_hosted" },
    { environment: "self_hosted" },
    { functionNames: [MANAGED_SYNTHETIC_FUNCTION_NAME, "read_workspace"] },
    { functionNames: [] },
    { mcp: [{ url: "https://example.invalid" }] },
    { webSearch: true },
    { subagents: true },
    { files: [] },
    { store: false },
    { boundaryVersion: "unqualified-version" },
  ])("rejects unqualified configuration %j", (change) => {
    const request = turn()
    expect(() => prepareManagedSyntheticTurn({ ...request, configuration: { ...request.configuration, ...change } }, authority())).toThrow(ManagedDataBoundaryError)
  })

  it("returns only fixed synthetic function data, with no source lookup", () => {
    expect(executeManagedSyntheticProbe(probe(), authority())).toEqual({ fixture: "m1a-fixed-probe-v1", value: "synthetic-ok" })
    const initial = { ...binding, providerSessionId: null }
    expect(() => executeManagedSyntheticProbe({ ...probe(), binding: initial }, { binding: initial, accessAllowed: true })).toThrow(ManagedDataBoundaryError)
  })

  it.each([
    { name: "read_workspace" },
    { arguments: { fixture: "customer-document" } },
    { arguments: { fixture: "m1a-fixed-probe-v1", query: "private-content" } },
    { arguments: '{"fixture":"m1a-fixed-probe-v1"}' },
  ])("rejects unexpected function input %j", (change) => {
    expect(() => executeManagedSyntheticProbe({ ...probe(), ...change }, authority())).toThrow(ManagedDataBoundaryError)
  })

  it("rejects unknown fixtures and malformed identity without leaking rejected input", () => {
    expect(() => prepareManagedSyntheticTurn({ ...turn(), fixtureId: "customer-question" }, authority())).toThrow(ManagedDataBoundaryError)
    expect(() => assertManagedSyntheticAccess({ ...binding, actorId: "secret-token" }, authority())).toThrow("Managed synthetic data boundary denied")
    expect(() => assertManagedSyntheticAccess(binding, undefined)).toThrow(ManagedDataBoundaryError)
  })
})
