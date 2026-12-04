import "server-only"
import {z} from "zod"
import {resolveAuthenticatedAppContext} from "@/lib/auth/request-context"
import {resolveDocumentCapabilities} from "@/lib/organization/document-capabilities"
import {createSupabaseAdminClient} from "@/lib/supabase/admin"
import {applicationSectionId} from "../lib/opportunity-application"
import {resourceMatchTargetSchema} from "../matching-types"

const target=resourceMatchTargetSchema.extend({matchId:z.uuid(),canvasId:z.string().min(1).max(128).nullable()})
const reference=z.strictObject({fileId:z.uuid(),versionId:z.uuid(),sha256:z.string().regex(/^[a-f0-9]{64}$/)})
const selected=target.extend({fileId:z.uuid(),versionId:z.uuid()})
const listing=target.extend({afterVersionId:z.uuid().optional()})
const unavailable=()=>new Error("Funding application attachment unavailable.")

async function command(input:z.output<typeof target>,action:"attach"|"open"|"remove"|"list",fileId?:string,versionId?:string,after?:string) {
  const {user,activeOrg,supabase}=await resolveAuthenticatedAppContext()
  if(activeOrg.orgId!==input.organizationId)throw unavailable()
  const capabilities=await resolveDocumentCapabilities(supabase,user.id,input.organizationId)
  if ("error" in capabilities || ((action==="attach"||action==="remove") && !capabilities.capabilities.canEdit)) throw unavailable()
  const {data,error}=await createSupabaseAdminClient({actorId:user.id,requestTimeoutMs:10000}).rpc("manage_funding_application_pdf",{
    p_action:action,p_org:input.organizationId,p_actor:user.id,p_match:input.matchId,p_resource:input.resourceId,
    p_revision:input.resourceRevision,p_canvas:input.canvasId,p_file:fileId??null,p_version:versionId??null,p_after:after??null,
  })
  if(error)throw unavailable()
  return {data,sectionId:applicationSectionId(input.matchId)}
}

export async function readFundingApplicationAttachments(value:unknown) {
  const input=listing.parse(value)
  const {data,sectionId}=await command(input,"list",undefined,undefined,input.afterVersionId)
  const result=z.strictObject({sectionId:z.literal(sectionId),attachments:z.array(reference).max(10)}).parse(data)
  return {...result,nextAfterVersionId:result.attachments.length===10?result.attachments[9].versionId:null}
}

export async function changeFundingApplicationAttachment(value:unknown,action:"attach"|"remove") {
  const input=selected.parse(value)
  const {data,sectionId}=await command(input,action,input.fileId,input.versionId)
  if(action==="remove") return z.strictObject({sectionId:z.literal(sectionId),removed:z.literal(true)}).parse(data)
  return reference.extend({sectionId:z.literal(sectionId),fileId:z.literal(input.fileId),versionId:z.literal(input.versionId)}).parse(data)
}

export async function readFundingApplicationPdf(value:unknown) {
  const input=selected.parse(value)
  const check=async()=>{
    const {data,sectionId}=await command(input,"open",input.fileId,input.versionId)
    return reference.extend({sectionId:z.literal(sectionId),fileId:z.literal(input.fileId),versionId:z.literal(input.versionId)}).parse(data)
  }
  const pinned=await check()
  const {openSavedDocumentPdfVersion}=await import("@/features/workspace-ai/managed-document-actions")
  const pdf=await openSavedDocumentPdfVersion({organizationId:input.organizationId,fileId:input.fileId,versionId:input.versionId})
  if("error" in pdf || pdf.version.sha256!==pinned.sha256 || (await check()).sha256!==pinned.sha256)throw unavailable()
  return pdf
}
