import { hasStrictChatObjectShape } from "@/features/workspace-ai/server/managed-chat-strict-schema"
import { afterEach, expect, it, vi } from "vitest"
import { canvasPlanActorAllowed } from "@/features/workspace-ai/server/managed-canvas-plan"
import { managedCanvasPlanSchema, requestsManagedCanvasPlan } from "@/lib/workspace/managed-canvas-plan"
import { managedChatOutputConfig, normalizeManagedChatReply } from "@/features/workspace-ai/server/managed-chat-output"
import { managedChatCreateRequest, managedChatRequestFits } from "@/features/workspace-ai/server/managed-chat-session"
import { financePlanPrompt, financePlanReply } from "./fixtures/managed-canvas-plan"

afterEach(() => vi.unstubAllEnvs())

it("keeps a saved Grants.gov follow-up out of the initial Finance plan admission path", () => {
  expect(requestsManagedCanvasPlan("Create a canvas plan using those Grants.gov notices.")).toBe(false)
  expect(requestsManagedCanvasPlan(financePlanPrompt)).toBe(true)
})

it("retains exact-canvas trials and scopes repeat tests to the configured personal account", () => {
  for (const flag of ["WORKSPACE_AI_MANAGED_CANVAS_PLANS","WORKSPACE_AI_DATA_VIEW_OUTPUTS","WORKSPACE_AI_FORM_OUTPUTS","NEXT_PUBLIC_WORKSPACE_AI_PRESENTATION"]) vi.stubEnv(flag,"1")
  vi.stubEnv("NEXT_PUBLIC_WORKSPACE_AI_ENABLED","true")
  for (const flag of ["WORKSPACE_AI_MANAGED_FUNDING_ENABLED","WORKSPACE_AI_MANAGED_NATIVE_CONTEXT_ENABLED","WORKSPACE_AI_MANAGED_QUESTIONS_ENABLED"]) vi.stubEnv(flag,"0")
  vi.stubEnv("WORKSPACE_AI_MANAGED_CANVAS_PLAN_ORGANIZATION_ID","test-owner")
  vi.stubEnv("WORKSPACE_AI_MANAGED_CANVAS_PLAN_ACTOR_ID","test-owner")
  vi.stubEnv("WORKSPACE_AI_MANAGED_CANVAS_PLAN_CANVAS_ID","finance")
  vi.stubEnv("WORKSPACE_AI_MANAGED_CANVAS_PLAN_SCOPE","")
  expect(canvasPlanActorAllowed("test-owner","test-owner","finance")).toBe(true)
  expect(canvasPlanActorAllowed("test-owner","test-owner","another")).toBe(false)
  vi.stubEnv("WORKSPACE_AI_MANAGED_CANVAS_PLAN_SCOPE","personal_account")
  expect(canvasPlanActorAllowed("test-owner","test-owner","another")).toBe(true)
  expect(canvasPlanActorAllowed("test-owner","test-owner",null)).toBe(true)
  expect(canvasPlanActorAllowed("other","test-owner","another")).toBe(false)
  expect(canvasPlanActorAllowed("test-owner","other","another")).toBe(false)
})

type FormatNode = {
  type?: string
  properties?: Record<string, FormatNode>
  required?: string[]
  additionalProperties?: boolean
  items?: FormatNode
  anyOf?: FormatNode[]
  const?: string
  enum?: string[]
}

it("requires a plan for the canonical Finance request in a closed provider schema", () => {
  for (const flag of ["WORKSPACE_AI_MANAGED_CANVAS_PLANS","WORKSPACE_AI_DATA_VIEW_OUTPUTS","WORKSPACE_AI_FORM_OUTPUTS","NEXT_PUBLIC_WORKSPACE_AI_PRESENTATION"]) vi.stubEnv(flag,"1")
  vi.stubEnv("NEXT_PUBLIC_WORKSPACE_AI_ENABLED","true")
  for (const flag of ["WORKSPACE_AI_MANAGED_FUNDING_ENABLED","WORKSPACE_AI_MANAGED_NATIVE_CONTEXT_ENABLED","WORKSPACE_AI_MANAGED_QUESTIONS_ENABLED"]) vi.stubEnv(flag,"0")
  const format = managedChatOutputConfig(true)?.format
  if (format?.type !== "json_schema") throw Error("Expected a provider plan schema")
  const root = format.schema as FormatNode
  const allowed = new Set(["type","properties","required","additionalProperties","items","minItems","maxItems","pattern","anyOf","const","enum"])
  let properties = 0, maxDepth = 0, stringChars = 0, enumValues = 0
  function check(node: FormatNode, depth: number) {
    // https://developers.openai.com/api/docs/guides/structured-outputs#supported-schemas
    expect(Object.keys(node).every(key => allowed.has(key))).toBe(true)
    maxDepth = Math.max(maxDepth,depth)
    if (node.type === "object") {
      const keys = Object.keys(node.properties ?? {})
      properties += keys.length
      stringChars += keys.join("").length
      expect(node.additionalProperties).toBe(false)
      expect([...(node.required ?? [])].sort()).toEqual(keys.sort())
      for (const child of Object.values(node.properties ?? {})) check(child,depth+1)
    }
    if (node.const) stringChars += node.const.length
    if (node.enum) {
      enumValues += node.enum.length
      const chars = node.enum.join("").length
      stringChars += chars
      if (node.enum.length > 250) expect(chars).toBeLessThanOrEqual(15000)
    }
    if (node.items) check(node.items,depth+1)
    for (const option of node.anyOf ?? []) check(option,depth)
  }
  expect(root.type).toBe("object")
  expect(root.anyOf).toBeUndefined()
  check(root,1)
  expect(root.properties?.result.anyOf).toBeUndefined()
  expect(root.properties?.result.properties?.kind.const).toBe("canvas_plan")
  const instructions = managedChatOutputConfig(true)?.instructions
  expect(instructions).toContain("To be confirmed")
  expect(instructions).toContain("Do not ask follow-up questions")
  const ordinary = managedChatOutputConfig(false)?.format
  expect(ordinary?.type === "json_schema" && (ordinary.schema as FormatNode).properties?.result.anyOf?.some(
    option => option.properties?.kind.const === "message")).toBe(true)
  expect(properties).toBeLessThanOrEqual(5000)
  expect(maxDepth).toBeLessThanOrEqual(10)
  expect(stringChars).toBeLessThanOrEqual(120000)
  expect(enumValues).toBeLessThanOrEqual(1000)
  expect(managedChatCreateRequest(financePlanPrompt,false,false,undefined,false,true)).toMatchObject({agent:{text:{format}}})
  expect(managedChatRequestFits({runId:"10000000-0000-4000-8000-000000000001",prompt:financePlanPrompt,questionsEnabled:false,nativeContextEnabled:false,continuation:false,canvasPlans:true})).toBe(true)
  expect(managedCanvasPlanSchema.safeParse(financePlanReply).success).toBe(true)
  expect(managedCanvasPlanSchema.safeParse({...financePlanReply,title:"x".repeat(91)}).success).toBe(false)
  expect(normalizeManagedChatReply(JSON.stringify({result:financePlanReply}),true)).toBeNull()
})

it("rejects unsupported union and open or partially required objects before provider admission", () => {
  const message = { type:"object",properties:{text:{type:"string"}},required:["text"],additionalProperties:false }
  const root = (result: unknown) => ({ type:"object",properties:{result},required:["result"],additionalProperties:false })
  expect(hasStrictChatObjectShape(root({anyOf:[message,message]}))).toBe(true)
  expect(hasStrictChatObjectShape(root({oneOf:[message,message]}))).toBe(false)
  expect(hasStrictChatObjectShape(root({...message,additionalProperties:true}))).toBe(false)
  expect(hasStrictChatObjectShape(root({...message,required:[]}))).toBe(false)
  expect(hasStrictChatObjectShape({anyOf:[message,message]})).toBe(false)
})
