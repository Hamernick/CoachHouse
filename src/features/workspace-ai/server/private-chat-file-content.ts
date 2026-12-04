import "server-only"
import { createHash } from "node:crypto"
import { privateFileByteLimit } from "../lib/private-chat-file"
import { extractKnowledgeDocx } from "./knowledge-docx"
import { extractKnowledgePdf } from "./knowledge-pdf"

const contentTypes: Record<string, string[]> = {
  pdf: ["application/pdf"], docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  json: ["application/json", "text/json", "text/plain"], txt: ["text/plain"],
  md: ["text/markdown", "text/plain", "text/x-markdown"], csv: ["text/csv", "application/vnd.ms-excel", "text/plain"],
}

export async function privateChatFileContent(file: File, signal: AbortSignal) {
  if (!file.size || file.size > privateFileByteLimit(file.name)) throw new Error("Choose a supported file within its size limit.")
  const format = file.name.split(".").at(-1)!.toLowerCase()
  const mime = file.type.split(";")[0].trim().toLowerCase()
  if (mime && mime !== "application/octet-stream" && !contentTypes[format].includes(mime))
    throw new Error("The file type does not match its name.")
  const bytes = Buffer.from(await file.arrayBuffer())
  let content: string
  try {
    if (format === "pdf") {
      const pdf = await extractKnowledgePdf(bytes, signal)
      if (pdf.pages.length !== pdf.totalPages || pdf.pages.some(page => page.start === page.end))
        throw new Error("Incomplete embedded text")
      content = pdf.content
    } else if (format === "docx") {
      content = (await extractKnowledgeDocx(bytes)).trim()
    } else {
      content = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
      if (format === "json") JSON.parse(content)
    }
  } catch {
    throw new Error(format === "pdf" ? "Choose a PDF with embedded text on every page and up to 40 pages."
      : format === "docx" ? "This Word document could not be read." : "Choose a valid UTF-8 file matching its format.")
  }
  if (!content.trim() || content.length > 2000 || Array.from(content).some(character => character < " " && !"\t\r\n".includes(character)))
    throw new Error("Choose a file with 1 to 2,000 readable characters.")
  const sourceSha256 = ["pdf", "docx", "json"].includes(format) ? createHash("sha256").update(bytes).digest("hex") : undefined
  return { content, sourceSha256 }
}
