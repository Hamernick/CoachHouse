import { createHash } from "node:crypto"
import { PDFDocument } from "pdf-lib"
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"
import { createZipArchive } from "@/lib/files/simple-zip"
import { loadManagedChatDraft, saveManagedChatDraft } from "@/features/workspace-ai/lib/managed-chat-draft"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"
import { ID, WORKSPACE } from "./fixtures/particle-fixtures"

const mocks = vi.hoisted(() => ({ context: vi.fn(), rpc: vi.fn() }))
vi.mock("@/features/workspace-ai/server/research-context", () => ({ loadResearchContext: mocks.context }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: mocks.rpc }) }))
import { uploadPrivateChatAttachment, promptWithChatAttachment } from "@/features/workspace-ai/server/private-chat-attachment"

const target = { organizationId: WORKSPACE, mode: "new_objective", canvasId: null, revision: 0 }
const scope = { organizationId: WORKSPACE, userId: ID(42), canvasId: null }
const context = { target, canvasId: null, user: { id: scope.userId } } as ResearchContext
const thread = ID(41), reference = { id: ID(40), revision: ID(39) }
const origin = "http://localhost"
function upload(name: string, data: Uint8Array, type = "", requestTarget = target) {
  const form = new FormData()
  form.set("file", new File([new Uint8Array(data)], name, { type }))
  form.set("target", JSON.stringify(requestTarget)); form.set("uploadScope", thread)
  return uploadPrivateChatAttachment(new Request(origin + "/api/workspace-ai/attachments", {
    method: "POST", headers: { origin, "x-chat-scope": JSON.stringify(target) }, body: form,
  }))
}
async function pdf(text: string) {
  const doc = await PDFDocument.create()
  const page = doc.addPage()
  if (text) page.drawText(text)
  return doc.save()
}
function docx(text: string) {
  return createZipArchive([{ name: "word/document.xml", data: '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>'+text+'</w:t></w:r></w:p></w:body></w:document>' }])
}
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_ATTACHMENTS", "1"); mocks.context.mockResolvedValue(context) })
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
describe("private chat document upload", () => {
  it.each(["pdf", "docx", "json"])("extracts real %s bytes, binds the original, and restores only the exact receipt", async format => {
    const name = "agenda."+format, content = format === "json" ? '{"agenda":"Garden"}' : "Garden"
    const bytes = format === "pdf" ? await pdf(content) : format === "docx" ? docx(content) : new TextEncoder().encode(content)
    mocks.rpc.mockResolvedValueOnce({ data: { name, reference } }).mockResolvedValueOnce({ data: { name, content } })
    expect(await (await upload(name, bytes)).json()).toEqual({ name, reference })
    expect(mocks.rpc).toHaveBeenCalledWith("private_chat_attachment", {
      p_org: WORKSPACE, p_actor: scope.userId, p_canvas: null, p_conversation: thread, p_existing: false, p_reference: null,
      p_file: { name, content }, p_source_sha256: createHash("sha256").update(bytes).digest("hex"),
    })
    let stored = ""
    vi.stubGlobal("sessionStorage", { setItem: (_key: string, value: string) => { stored = value }, getItem: () => stored })
    saveManagedChatDraft(scope, null, { ...loadManagedChatDraft(scope, null), id: thread, attachment: reference, fileName: name })
    const restored = loadManagedChatDraft(scope, null)
    expect(restored).toMatchObject({ id: thread, attachment: reference, fileName: name })
    expect(stored).not.toContain(content)
    const prompt = JSON.parse((await promptWithChatAttachment("Review", context, restored.id, false, restored.attachment!))!)
    expect(prompt.attachedText).toEqual({ name, content })
    if (format !== "json") expect(prompt.coverage).toMatch(/text only/i)
    expect(mocks.rpc).toHaveBeenLastCalledWith("private_chat_attachment", expect.objectContaining({
      p_reference: reference, p_file: null, p_actor: scope.userId, p_conversation: thread,
    }))
  })
  it("rejects unreadable, mismatched or incomplete sources before saving", async () => {
    const utf8 = new TextEncoder()
    for (const [name, bytes, type] of [
      ["invalid.json", utf8.encode("{"), ""], ["renamed.pdf", utf8.encode("text"), "application/pdf"],
      ["invalid.docx", utf8.encode("text"), ""], ["scan.pdf", await pdf(""), ""],
      ["large.docx", docx("a".repeat(2001)), ""], ["wrong.json", utf8.encode('{"a":1}'), "image/png"],
    ] as const) expect((await upload(name, bytes, type)).status).toBe(422)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it("checks the target before accepting expanded request bytes, and fails closed on a missing migration", async () => {
    const data = new TextEncoder().encode('{"a":1}')
    expect((await upload("x.json", data, "", { ...target, organizationId: ID(45) })).ok).toBe(false)
    expect(mocks.rpc).not.toHaveBeenCalled()
    mocks.rpc.mockResolvedValueOnce({ error: { code: "PGRST202" } })
    expect((await upload("x.json", data)).ok).toBe(false)
    mocks.context.mockRejectedValueOnce(new Error("Workspace unavailable"))
    expect((await upload("x.pdf", new Uint8Array(20_000))).ok).toBe(false)
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })
})
