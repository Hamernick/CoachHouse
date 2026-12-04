"use server"
import {changeFundingApplicationAttachment,readFundingApplicationAttachments,readFundingApplicationPdf} from "./server/application-pdf-attachments"
import { revalidatePath } from "next/cache"
import type { ResourceMatchTarget } from "./matching-types"
import { loadResourceMatches, searchResourceMatches, changeResourceMatch, reviewResourceMatch } from "./server/resource-matches"
import { prepareResourceApplication } from "./server/opportunity-application"

export async function getResourceOpportunityMatches(target:ResourceMatchTarget) {
  try { return await loadResourceMatches(target) } catch(error) { return {error:error instanceof Error?error.message:"Matches unavailable."} }
}
export async function findResourceOpportunityMatches(input:unknown) {
  try { return await searchResourceMatches(input) } catch(error) { return {error:error instanceof Error?error.message:"Search unavailable."} }
}
export async function updateResourceOpportunityMatch(input:unknown) {
  try { const result=await changeResourceMatch(input);revalidatePath("/workspace");return result } catch(error) { return {error:error instanceof Error?error.message:"Match update unavailable."} }
}
export async function reviewResourceOpportunityMatch(input:unknown) {
  try { return await reviewResourceMatch(input) } catch(error) { return {error:error instanceof Error?error.message:"Review could not be saved."} }
}
export async function prepareResourceOpportunityApplication(input:unknown) {
  try { const result=await prepareResourceApplication(input);revalidatePath("/workspace");return result }
  catch(error) { return {error:error instanceof Error?error.message:"Application draft could not be prepared."} }
}

export async function attachFundingApplicationPdf(input:unknown) {
  try { return await changeFundingApplicationAttachment(input,"attach") } catch {return {error:"Funding application attachment unavailable."}}
}
export async function removeFundingApplicationPdf(input:unknown) {
  try { return await changeFundingApplicationAttachment(input,"remove") } catch {return {error:"Funding application attachment unavailable."}}
}
export async function listFundingApplicationPdfs(input:unknown) {
  try { return await readFundingApplicationAttachments(input) } catch {return {error:"Funding application attachment unavailable."}}
}
export async function openFundingApplicationPdf(input:unknown) {
  try { return await readFundingApplicationPdf(input) } catch {return {error:"Funding application attachment unavailable."}}
}

export async function getFundingApplicationBudget(input: unknown) {
  try { return await (await import("./server/funding-application-budget")).readFundingApplicationBudget(input) }
  catch { return { error: "The application budget is unavailable." } }
}

export async function updateFundingApplicationBudget(input: unknown) {
  try { return await (await import("./server/funding-application-budget")).editFundingApplicationBudget(input) }
  catch { return { error: "The budget could not be saved. Reopen the application before retrying." } }
}

export async function getFundingApplicationFiles(input: unknown, mode: "list" | "choices") {
  try {
    if (mode !== "list" && mode !== "choices") throw Error()
    return await (await import("./server/application-saved-files")).listApplicationFiles(input, mode)
  } catch { return { error: "Application files could not be opened. Check your access and the saved application." } }
}

export async function changeFundingApplicationFile(input: unknown, action: "attach" | "remove") {
  try {
    if (action !== "attach" && action !== "remove") throw Error()
    return await (await import("./server/application-saved-files")).changeApplicationFile(input, action)
  } catch { return { error: "The attachment change could not be confirmed. Reopen the application files." } }
}

export async function downloadFundingApplicationFile(input: unknown) {
  try { return await (await import("./server/application-saved-files")).downloadApplicationFile(input) }
  catch { return { error: "The saved file could not be downloaded. Check your access and the saved application." } }
}
