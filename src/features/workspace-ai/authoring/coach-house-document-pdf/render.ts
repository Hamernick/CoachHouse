import { createHash } from "node:crypto"
import { link, mkdtemp, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { renderManagedPdfText } from "../../server/managed-pdf-text"

const digest = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex")

async function render() {
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of process.stdin) {
    length += chunk.length
    if (length > 1024 * 1024) throw new Error("PDF input exceeds 1 MiB.")
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks)
  const input: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw))
  if (!input || typeof input !== "object" || Array.isArray(input)
    || Object.keys(input).sort().join(",") !== "sourceRevision,text,title"
    || !("title" in input) || typeof input.title !== "string" || !input.title.trim()
    || !("text" in input) || typeof input.text !== "string"
    || !("sourceRevision" in input) || typeof input.sourceRevision !== "string" || !/^[0-9a-f]{64}$/.test(input.sourceRevision)) {
    throw new Error("Expected an authorized title, plain text and source revision.")
  }
  const { title, text } = input
  const bytes = await renderManagedPdfText(title, () => text)
  const temp = await mkdtemp(join(process.cwd(), ".coach-house-pdf-"))
  try {
    const staged = join(temp, "document.pdf")
    await writeFile(staged, bytes, { flag: "wx" })
    await link(staged, join(process.cwd(), "document.pdf"))
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
  process.stdout.write(JSON.stringify({ skill: "coach-house-document-pdf", version: "1.0.0",
    template: "managed-document-text", templateVersion: 2, sourceRevision: input.sourceRevision,
    inputSha256: digest(raw), file: "document.pdf", sizeBytes: bytes.byteLength, sha256: digest(bytes) }) + "\n")
}

render().catch((error: unknown) => {
  const detail = error instanceof Error && error.name === "Error" && !("code" in error) ? error.message : "Unable to produce this PDF."
  process.stderr.write(detail + "\n")
  process.exitCode = 1
})
