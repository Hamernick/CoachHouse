import "server-only"
import { env } from "@/lib/env"
import { personalMailInstruction, researchGoogleMailToolDescriptors } from "../lib/research-google-mail-contract"
import { researchPublicRequest } from "./research-public-request"
import type OpenAI from "openai"
import { zodTextFormat } from "openai/helpers/zod"
import type { ResponseInputItem, Tool } from "openai/resources/responses/responses"
import { z } from "zod"
import { formDefinitionSchema } from "@/features/organization-forms"
import { knowledgeToolDescriptors, tableAnalysisToolDescription, knowledgeReadResultSchema } from "../lib/knowledge-tool-contract"
import { providerResearchSchema, type ResearchRequest } from "../research-types"
import { researchInstructions, researchFormInstructions, conversationResponseInstructions, tableAnalysisInstructions } from "../lib/research-skills"
import { supportsConversationReplies } from "../lib/research-response"
import { researchFormOutputsEnabled, researchDataViewOutputsEnabled, researchProviderOutputSchema } from "./research-output-config"
import type { researchConfig } from "./research-config"
import type { ResearchContext } from "./research-context"
import { researchPrompt } from "./research-prompt"
import { ResearchRecoveryError } from "./research-recovery"
import { researchDataViewInstructions } from "../lib/research-data-view-instructions"
import { compactResearchToolMessages, researchToolReferenceInstruction } from "./research-tool-message-compaction"

type Config = ReturnType<typeof researchConfig>
type ResearchProviderRequest = OpenAI.Responses.ResponseCreateParamsStreaming & {
  prompt_cache_options?: { mode: "explicit" }
}

const editableNoteContext = z.object({ objective: z.object({ selectedPlan: z.object({ members: z.array(z.object({
  id: z.string().startsWith("particle:"), revision: z.number().int().nonnegative(),
  editableForm: z.object({ definition: formDefinitionSchema, expectedRevision: z.number().int().nonnegative() }).optional(),
  editableNote: z.object({ content: z.string().max(6000), expectedRevision: z.number().int().nonnegative() }).optional(),
})) }) }) })

/** The first user envelope is produced by researchPrompt, not raw user text or tool output. */
function hasEditableContext(messages: ResponseInputItem[], kind: "editableNote" | "editableForm") {
  const first = messages[0]
  if (!first || !("role" in first) || first.role !== "user" || !("content" in first) || typeof first.content !== "string") return false
  try {
    const context = editableNoteContext.safeParse(JSON.parse(first.content))
    return context.success && context.data.objective.selectedPlan.members.some(member =>
      member[kind] && member[kind].expectedRevision === member.revision)
  } catch { return false }
}

/** One request shape for admission and dispatch; schemas count toward input capacity. */
export function researchProviderRequest(config: Config, messages: ResponseInputItem[], round = 0, repairUsed = false, conversation = false, tableAnalysis = false, personalRead = false): ResearchProviderRequest {
  const tools: Tool[] = !repairUsed && round < config.maxRounds - 1 ? knowledgeToolDescriptors.map(tool => ({
    type: "function", name: tool.name, description: tool.description + (tableAnalysis && tool.name === "read_workspace" ? tableAnalysisToolDescription : ""),
    parameters: z.toJSONSchema(tool.name === "read_workspace" && !tableAnalysis ? tool.providerInputSchema.omit({tableAnalysis:true}) : tool.providerInputSchema), strict: true,
  })) : []
  if (conversation && env.GOOGLE_MAIL_ENABLED === "true" && !repairUsed && round < config.maxRounds - 1) tools.push(...researchGoogleMailToolDescriptors.map(tool => ({
    type: "function" as const, name: tool.name, description: tool.description, parameters: z.toJSONSchema(tool.providerInputSchema), strict: true,
  })))
  const first = messages[0]
  let formEditMode: string | undefined
  if (first && "role" in first && first.role === "user" && "content" in first && typeof first.content === "string") {
    try { formEditMode = z.object({ outputs: z.object({ formEditMode: z.enum(["grounded_question_edit", "question_edit_with_sources"]).optional() }) }).parse(JSON.parse(first.content)).outputs.formEditMode } catch { /* No authoritative form-edit mode. */ }
  }
  const formEdit = Boolean(formEditMode) && researchFormOutputsEnabled() && hasEditableContext(messages, "editableForm")
  const availableSchema = researchProviderOutputSchema(conversation)
  // A selected form-edit turn uses one typed form schema, not a duplicate creation schema.
  const outputSchema = formEdit ? availableSchema.extend({ items: providerResearchSchema.shape.items }) : availableSchema
  const noteSchema = hasEditableContext(messages, "editableNote") ? outputSchema : outputSchema.omit({ noteEdits: true })
  const selectedSchema = formEdit ? noteSchema : noteSchema.omit({ formEdits: true })
  const formatSchema = personalRead ? selectedSchema.extend({ responseKind: z.enum(["answer", "clarify"]) }) : selectedSchema
  const params: ResearchProviderRequest = {model:config.tariff.model,store:false,stream:true,service_tier:"default",
    // Explicit mode without breakpoints avoids unpriced cache writes on this model.
    ...(config.tariff.model === "gpt-6.1-sol" ? {prompt_cache_options:{mode:"explicit" as const}} : {}),
    instructions:researchDataViewInstructions(researchFormOutputsEnabled() ? researchFormInstructions : researchInstructions, researchDataViewOutputsEnabled()) + (conversation ? `\n${conversationResponseInstructions}` : "") + (tableAnalysis ? `\n${tableAnalysisInstructions}` : "") + (conversation && (env.GOOGLE_MAIL_ENABLED === "true" || personalRead) ? `\n${personalMailInstruction}` : ""),input:messages,tools,
    max_output_tokens:config.maxOutputTokens,include:["reasoning.encrypted_content"],
    text:{format:zodTextFormat(formatSchema,"workspace_research")},
  }
  if (researchRequestFits(params, config.maxInputBytes)) return params
  const projection = compactResearchToolMessages(messages)
  const compact = projection.compacted ? { ...params, input: projection.messages, instructions: `${params.instructions}\n${researchToolReferenceInstruction}` } : params
  const bounded = Buffer.byteLength(JSON.stringify(compact)) < Buffer.byteLength(JSON.stringify(params)) ? compact : params
  if (researchRequestFits(bounded,config.maxInputBytes)) return bounded
  if (formEditMode === "grounded_question_edit" && formEdit && tools.length) {
    const formOnly = { ...bounded, tools: [], instructions: `${bounded.instructions}\nThis turn edits the complete selected form only. Do not create new forms or claim other source reads. Ask for missing external facts; preserve all supplied question content.` }
    if (researchRequestFits(formOnly, config.maxInputBytes)) return formOnly
  }
  // A complete CSV result can exceed the next request only because the optional
  // tool declarations remain. Preserve every source/evidence byte and use the
  // existing answer-only completion shape; never spend more or drop unique data.
  const hasCsvCalculation = round > 0 && messages.some(item => {
    if (item.type !== "function_call_output" || typeof item.output !== "string") return false
    try { const parsed=knowledgeReadResultSchema.safeParse(JSON.parse(item.output)); return parsed.success && parsed.data.results.some(record => "evidence" in record && record.evidence.tableAnalysis?.csv) }
    catch { return false }
  })
  if (hasCsvCalculation && tools.length) {
    const answerOnly = {...bounded,tools:[],instructions:`${bounded.instructions}\nThe remaining request budget permits an answer only. Use verified supplied evidence; report missing evidence without guessing or claiming further reads.`}
    if (researchRequestFits(answerOnly,config.maxInputBytes)) return answerOnly
  }
  // The caller still applies the whole-request admission and cost checks.
  return bounded
}

export function researchRequestFits(params: OpenAI.Responses.ResponseCreateParamsStreaming, maximumBytes: number) {
  return Buffer.byteLength(JSON.stringify(params)) <= maximumBytes
}

/** Quote checks known context; admission repeats with the actual submitted request. */
export function assertInitialResearchRequestFits(context: ResearchContext, request: Pick<ResearchRequest, "prompt" | "skill" | "target" | "publicResearch" | "parentRunId">, config: Config, selectedContext: readonly unknown[] = []) {
  if (!initialResearchRequestFits(context, request, config, selectedContext)) throw new ResearchRecoveryError("context_too_large")
}

export function initialResearchRequestFits(context: ResearchContext, request: Pick<ResearchRequest, "prompt" | "skill" | "target" | "publicResearch" | "parentRunId">, config: Config, selectedContext: readonly unknown[] = []) {
  if (request.publicResearch && !researchRequestFits(researchPublicRequest(request.publicResearch,config.tariff.model,config.maxOutputTokens),config.maxInputBytes)) return false
  const params = researchProviderRequest(config, [{role:"user",content:researchPrompt(context, request, selectedContext)}], 0, false, supportsConversationReplies(request),hasResearchTableSources(context,selectedContext))
  return researchRequestFits(params, config.maxInputBytes)
}

/** Exposing a calculation shape is not a source grant; execution rereads authority. */
export function hasResearchTableSources(context: ResearchContext, records: readonly unknown[] = []) {
  return context.graph.particles.some(item => item.type === "activity" && item.data.widget?.kind === "data_view") ||
    records.some(item => { const record = z.object({file:z.object({format:z.literal("csv")})}).safeParse(item); return record.success })
}
