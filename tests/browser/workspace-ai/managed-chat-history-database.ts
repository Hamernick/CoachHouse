import { readFileSync } from "node:fs"
import { recentChatPage } from "../../../src/features/workspace-ai/lib/recent-chat-page"
import type { ChatMutation, ConversationListCursor, ResearchConversationTurn } from "../../../src/features/workspace-ai/lib/research-conversation"
import { creditOrg } from "./credit-actions"
import { scope } from "./fixture-data"

type Seed = { rootId: string; title: string; legacy?: boolean; turns: { id: string; turn: number; createdAt: string; prompt: string; summary: string }[] }
type AttachmentFile = { name: string; content: string }
type AttachmentReceipt = { name: string; reference: { id: string; revision: string } }

// Provider replies and signed-in actor identity are fixtures. Both browsers read
// their history through the same scoped PostgreSQL pages, rows and mutations.
export async function startHistoryDatabase(initial: Seed[], { privateAttachments = false } = {}) {
  const { installChatCanvasDependencies } = await import("../../../supabase/tests/workspace-ai-commercial-browser.mjs")
  const { startCommercialDatabase, closeCommercialDatabase } = await import("../../../supabase/tests/workspace-ai.test.mjs")
  const identity = { org: creditOrg, actor: scope.userId }
  const claims = `set role service_role; set request.jwt.claim.role='service_role';
    set request.headers='{"x-coach-house-actor-id":"${scope.userId}"}';`
  try {
    const sql = startCommercialDatabase()
    installChatCanvasDependencies(sql)
    for (const file of ["20261107200000_workspace_chat_canvas_authority", "20261123090000_workspace_recent_chat_pages"]) {
      sql(readFileSync(`supabase/migrations/${file}.sql`, "utf8"))
    }
    if (privateAttachments) sql(readFileSync("supabase/migrations/20261123070000_private_chat_attachments.sql", "utf8"))
    sql(`insert into profiles(id) values(:'org'),(:'actor');
      insert into auth.users(id) values(:'org'),(:'actor');
      insert into organizations(user_id) values(:'org');
      insert into organization_memberships(org_id,member_id,role) values(:'org',:'actor','staff');
      insert into ai_credit_wallets(org_id,enabled) values(:'org',true) on conflict do nothing;`, identity)

    function save(chat: Seed, previousRunId: string | null = null) {
      const rows = chat.turns.map((turn, index) => ({ ...turn, parent: chat.turns[index - 1]?.id ?? previousRunId }))
      sql(`insert into workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,
          max_provider_microdollars,status,charged_credits,provider_microdollars,provider_cost_state,settled_at,proposal,created_at)
        select (t->>'id')::uuid,:'org',:'actor',repeat('a',64),'plan',
          (case when :'legacy'::boolean then '{}'::jsonb else '{"runtime":"managed_chat"}'::jsonb end)
          || jsonb_build_object('kind','particle_research','mode','new_objective','revision',0,
            'userId',:'actor'::text,'organizationId',:'org'::text,'canvasId',null,
            'conversation',jsonb_build_object('id',:'root'::text,'parentId',t->'parent','turn',t->'turn','draftRevision',0)),
          t->>'prompt','{}',1,1,'succeeded',0,0,'measured',now(),
          jsonb_build_object('title',:'title'::text,'summary',t->>'summary','responseKind','answer')::text,
          (t->>'createdAt')::timestamptz from jsonb_array_elements(:'rows'::jsonb) t order by (t->>'turn')::int;`,
        { ...identity, root: chat.rootId, title: chat.title, legacy: String(chat.legacy ?? false), rows: JSON.stringify(rows) })
    }
    for (const chat of initial) save(chat)

    function read(rootId?: string | null, beforeTurn?: number, before?: ConversationListCursor) {
      const call = rootId
        ? "public.page_workspace_research_conversation(:'org',:'actor',null,:'root',nullif(:'turn','')::int)"
        : "public.page_workspace_recent_chats(:'org',:'actor',null,nullif(:'pin','')::boolean,nullif(:'date','')::timestamptz,nullif(:'id','')::uuid)"
      try {
        const data = sql(claims + `with visible as materialized (select item, n from jsonb_array_elements(${call}) with ordinality v(item,n)),
          turns as materialized (select item,n,public.read_workspace_ai_run((item->>'id')::uuid,:'org',:'actor')->'conversation_messages' as messages from visible)
          select coalesce(jsonb_agg(item || jsonb_build_object('title',coalesce(item->>'customTitle',messages#>>'{1,parts,1,data,title}'),
            'prompt',messages#>>'{0,parts,0,text}','summary',messages#>>'{1,parts,0,text}','unavailable',false,'applied',false)
            order by n),'[]') from turns;`, { ...identity, root: rootId ?? "", turn: beforeTurn ?? "", pin: before?.pinned ?? "", date: before?.createdAt ?? "", id: before?.id ?? "" })
        const entries: ResearchConversationTurn[] = JSON.parse(data)
        if (!rootId) return recentChatPage(entries)
        return { entries, turns: entries, beforeTurn: entries.length === 12 && entries[0].turn > 1 ? entries[0].turn : null }
      } catch (error) {
        if (rootId && error instanceof Error && error.message.includes("DETAIL:  workspace_chat_root_unavailable"))
          return { entries: [], turns: [], beforeTurn: null }
        if (error instanceof Error && /Chat unavailable|Verified chat actor required/.test(error.message))
          return { error: "Chat unavailable" }
        throw error
      }
    }

    function attachment(conversation: string, operation: { file: AttachmentFile }): AttachmentReceipt
    function attachment(conversation: string, operation: { reference: AttachmentReceipt["reference"] }): AttachmentFile
    function attachment(conversation: string, operation: { file: AttachmentFile } | { reference: AttachmentReceipt["reference"] }) {
      const result = sql(claims + `select public.private_chat_attachment(:'org',:'actor',null,:'conversation',false,
        nullif(:'file','')::jsonb,nullif(:'reference','')::jsonb);`, {
        ...identity, conversation, file: "file" in operation ? JSON.stringify(operation.file) : "",
        reference: "reference" in operation ? JSON.stringify(operation.reference) : "",
      })
      return JSON.parse(result)
    }

    return {
      read,
      attachment,
      mutate(change: ChatMutation) {
        sql(claims + `select public.manage_workspace_research_conversation(:'org',:'actor',null,:'root',:'action',:'revision',nullif(:'title',''),nullif(:'pinned','')::boolean)`,
          { ...identity, root: change.rootId, action: change.action, revision: change.revision,
            title: change.action === "rename" ? change.title : "", pinned: change.action === "pin" ? change.pinned : "" })
        return { ok: true }
      },
      create(id: string, prompt: string, reply: string, rootId?: string) {
        const history = rootId ? read(rootId) : null
        const previous = history && "turns" in history ? history.turns?.at(-1) : undefined
        if (rootId && !previous) throw new Error("The fixture conversation is unavailable.")
        save({
          rootId: rootId ?? id,
          title: previous?.title ?? prompt,
          turns: [{ id, turn: (previous?.turn ?? 0) + 1, createdAt: new Date().toISOString(), prompt, summary: reply }],
        }, previous?.id)
      },
      restrictCanvas(restricted: boolean) {
        sql(`insert into public.workspace_source_audiences(org_id,canvas_id,canvas_private) values(:'org','default',:'restricted')
          on conflict(org_id,canvas_id) do update set canvas_private=excluded.canvas_private`, {...identity, restricted: String(restricted)})
      },
      revoke() { sql("delete from organization_memberships where member_id=:'actor' and org_id=:'org'", identity) },
      close: closeCommercialDatabase,
    }
  } catch (error) { closeCommercialDatabase(); throw error }
}
