import { randomUUID, createHash } from "node:crypto"
import { expect,it,vi } from "vitest"
import { updateRoadmapSection } from "@/lib/roadmap/mutations"
import { graph } from "./fixtures/particle-fixtures"
import { grantDocumentAdminFixtureClient, grantDocumentFixtureClient, interruptPresentationCommitOnce } from "./fixtures/managed-grant-document-profile"
import { worksheetFixtureOrg as org, worksheetFixtureSql as sql } from "./fixtures/managed-worksheet-http"
import { attachFundingApplicationPdf, listFundingApplicationPdfs, openFundingApplicationPdf, removeFundingApplicationPdf } from "@/features/workspace-finance/matching-actions"
import { exportManagedDocument, saveManagedDocumentPdfVersion, openSavedDocumentPdfVersion, listSavedDocumentPdfVersions, saveManagedDocumentPptxVersion, openSavedDocumentPptxVersion, listSavedDocumentPptxVersions } from "@/features/workspace-ai/managed-document-actions"
vi.mock("next/cache",async original=>({...await original<object>(),revalidatePath:vi.fn(),revalidateTag:vi.fn()}))
vi.mock("@/lib/auth/request-context",()=>({resolveAuthenticatedAppContext:async()=>({user:{id:org},activeOrg:{orgId:org,role:"owner"},supabase:grantDocumentFixtureClient()})}))
vi.mock("@/lib/organization/active-org",async original=>({...await original<object>(),resolveActiveOrganization:async()=>({orgId:org,role:"owner"})}))
vi.mock("@/lib/supabase/admin",()=>({createSupabaseAdminClient:({actorId}:{actorId?:string}={})=>grantDocumentAdminFixtureClient(actorId??org)}))
vi.mock("@/lib/supabase/server",()=>({createSupabaseServerClient:async()=>grantDocumentFixtureClient()}))
vi.mock("@/features/workspace-ai/server/research-context",()=>({loadResearchContext:async(target:unknown)=>({user:{id:org},activeOrg:{orgId:org,role:"owner"},canvasId:null,target,graph:graph([]),supabase:grantDocumentFixtureClient()})}))

it.skipIf(!process.env.GRANT_PDF_STORAGE_ORIGIN)("saves, retries and reopens sourced grant PDF and PPTX versions through native actions",async()=>{
  const runId=sql(`select g.run_id from public.generated_grant_pdfs g join public.workspace_ai_runs r on r.id=g.run_id
    join public.workspace_ai_saved_grant_documents d on d.run_id=g.run_id left join public.workspace_research_chats c on c.root_id=(r.target#>>'{conversation,id}')::uuid
    where g.org_id='${org}' and g.actor_id='${org}' and g.source_removed_at is null and g.published_kind='grant_plan'
      and d.removed_at is null and c.deleted_at is null order by r.created_at desc limit 1`)
  expect(runId).toMatch(/^[a-f0-9-]{36}$/)
  const scope={organizationId:org,canvasId:null,runId}
  // Reusing a saved section exercises a real source edit. Each test version
  // has a fresh revision and keeps the originally accepted grant provenance.
  const {data: row}=await grantDocumentFixtureClient().from("organizations").select("profile,updated_at").eq("user_id",org).maybeSingle()
  const change=updateRoadmapSection(row.profile,"chat-document-"+runId,{title:"Reviewed grant application",content:"<p>Reviewed submission "+randomUUID()+".</p>"})
  expect(await grantDocumentAdminFixtureClient(org).rpc("commit_roadmap_profile",{p_org:org,p_expected_updated_at:row.updated_at,
    p_profile:change.nextProfile,p_support:false,p_require_storage:true})).toMatchObject({data:true,error:null})
  const pdf=await exportManagedDocument(scope,"pdf")
  if("error" in pdf)throw Error(pdf.error)
  const digest=createHash("sha256").update(pdf.bytes).digest("hex")
  const save={...scope,expectedSourceRevision:pdf.provenance.sourceRevision}
  const accepted=await saveManagedDocumentPdfVersion(save)
  if("error" in accepted)throw Error(accepted.error)
  expect(accepted.version.sha256).toBe(digest)
  expect(await saveManagedDocumentPdfVersion(save)).toEqual(accepted)
  const {fileId,versionId}=accepted.version
  const reopened=await openSavedDocumentPdfVersion({organizationId:org,fileId,versionId})
  if("error" in reopened)throw Error(reopened.error)
  expect(Buffer.from(reopened.bytes).equals(Buffer.from(pdf.bytes))).toBe(true)
  const listed=await listSavedDocumentPdfVersions({organizationId:org,sectionId:"chat-document-"+runId,limit:1})
  if("error" in listed)throw Error(listed.error)
  expect(JSON.stringify(listed)).toContain(versionId)

  const pptx = await exportManagedDocument(scope, "pptx")
  if ("error" in pptx) throw Error(pptx.error)
  const deckAddress = { ...scope, requestId: randomUUID(), expectedSourceRevision: pptx.provenance.sourceRevision }
  interruptPresentationCommitOnce(deckAddress.requestId)
  const recovered = await saveManagedDocumentPptxVersion(deckAddress)
  expect(recovered).toHaveProperty("version")
  const deck = await saveManagedDocumentPptxVersion(deckAddress)
  if ("error" in deck) throw Error(deck.error)
  expect(recovered).toEqual(deck)
  expect(deck.version.fileId).not.toBe(fileId)
  expect(await saveManagedDocumentPptxVersion(deckAddress)).toEqual(deck)
  const opened = await openSavedDocumentPptxVersion({ organizationId: org, fileId: deck.version.fileId, versionId: deck.version.versionId })
  if ("error" in opened) throw Error(opened.error)
  expect(Buffer.from(opened.bytes).equals(Buffer.from(pptx.bytes))).toBe(true)
  expect(opened.version.sha256).toBe(pptx.provenance.sha256)

  const admin = grantDocumentAdminFixtureClient(org)
  const application = { p_org: org, p_actor: org, p_match: "10000000-0000-4000-8000-000000000930",
    p_resource: "10000000-0000-4000-8000-000000000960", p_revision: 1, p_canvas: null }
  const attachments = (action: string, ref?: { fileId: string; versionId: string }, revision = 1) =>
    admin.rpc("manage_funding_application_saved_file", { ...application, p_action: action, p_revision: revision,
      p_file: ref?.fileId ?? null, p_version: ref?.versionId ?? null, p_after: null })
  expect(await attachments("choices")).toMatchObject({ error: null })
  expect(await attachments("open", deck.version)).toMatchObject({ error: { code: "42501" } })
  for (const version of [accepted.version, deck.version]) {
    const ref = { fileId: version.fileId, versionId: version.versionId }
    const attached = await attachments("attach", ref)
    expect(attached).toMatchObject({ data: { ...ref, sha256: version.sha256 }, error: null })
    expect(await attachments("attach", ref)).toEqual(attached)
    expect(await attachments("open", ref)).toEqual(attached)
    expect((await attachments("list")).data.files).toEqual(expect.arrayContaining([expect.objectContaining(ref)]))
    expect((await attachments("open", ref, 2)).error).toBeTruthy()
    expect(await attachments("remove", ref)).toMatchObject({ data: { removed: true } })
    expect((await attachments("open", ref)).error).toBeTruthy()
  }
},60000)

it.skipIf(!process.env.GRANT_PDF_STORAGE_ORIGIN)("pins the accepted version to the selected application and keeps source access live",async()=>{
  const saved=JSON.parse(sql(`select jsonb_build_object('fileId',g.file_id,'versionId',g.version_id,'runId',g.run_id,'sha256',g.sha256,
    'rootId',r.target#>>'{conversation,id}') from public.generated_grant_pdfs g join public.workspace_ai_runs r on r.id=g.run_id
    join public.document_file_versions v on v.id=g.version_id where g.org_id='${org}' and g.actor_id='${org}'
    and g.source_removed_at is null and g.published_kind='grant_plan' and coalesce(to_jsonb(g)->>'format','pdf')='pdf'
    order by v.created_at desc limit 1`))
  const destination={organizationId:org,resourceId:"10000000-0000-4000-8000-000000000960",resourceRevision:1,canvasId:null,matchId:"10000000-0000-4000-8000-000000000930"}
  const input={...destination,fileId:saved.fileId,versionId:saved.versionId}
  const attached=await attachFundingApplicationPdf(input)
  expect(attached).toMatchObject({sectionId:"application-"+input.matchId,sha256:saved.sha256,versionId:saved.versionId})
  expect(await attachFundingApplicationPdf(input)).toEqual(attached)
  const listed=await listFundingApplicationPdfs(destination)
  if("error" in listed)throw Error(listed.error)
  expect(listed.attachments.filter(a=>a.versionId===saved.versionId)).toHaveLength(1)
  const open=await openFundingApplicationPdf(input)
  if("error" in open)throw Error(open.error)
  expect(createHash("sha256").update(open.bytes).digest("hex")).toBe(saved.sha256)
  expect(await openFundingApplicationPdf({...input,matchId:"10000000-0000-4000-8000-000000000931"})).toHaveProperty("error")

  // Both transitions run inside one rollback so this reusable fixture keeps
  // its original chat, source and accepted file. No private bytes are copied.
  const args=`'${org}','${org}','${input.matchId}','${input.resourceId}',1,null,'${saved.fileId}','${saved.versionId}',null`
  expect(sql(`begin;
    select updated_at as old_time,jsonb_set(profile,'{roadmap,sections}',(select coalesce(jsonb_agg(s),'[]') from jsonb_array_elements(profile#>'{roadmap,sections}') s
      where s->>'id'<>'chat-document-${saved.runId}')) as revised from public.organizations where user_id='${org}' \\gset
    set local role service_role;set local request.jwt.claim.role='service_role';set local request.headers='{"x-coach-house-actor-id":"${org}"}';
    select public.manage_workspace_research_conversation('${org}','${org}',null,'${saved.rootId}','delete',
      (public.manage_workspace_research_conversation('${org}','${org}',null,'${saved.rootId}','read')->>'revision')::bigint)->>'deleted';
    select public.manage_funding_application_pdf('open',${args})->>'sha256';
    select public.commit_roadmap_profile('${org}',:'old_time',:'revised',false,true);
    select jsonb_array_length(public.manage_funding_application_pdf('list','${org}','${org}','${input.matchId}','${input.resourceId}',1,null,null,null,null)->'attachments');
    rollback;`)).toBe(["true",saved.sha256,"t","0"].join("\n"))
  expect(await removeFundingApplicationPdf(input)).toMatchObject({removed:true})
},60000)

it.skipIf(
  !process.env.SOURCE_FREE_DOCUMENT_PDF_RUN ||
    !process.env.GRANT_PDF_STORAGE_ORIGIN
)(
  "reopens accepted source-free document PDF after chat deletion and denies mismatched issuer, source revision and removed section",
  async () => {
    const runId = process.env.SOURCE_FREE_DOCUMENT_PDF_RUN!
    expect(runId).toMatch(/^[a-f0-9-]{36}$/)
    const scope = { organizationId: org, canvasId: null, runId }
    // The restored local fixture contains the typed, completed root. The product actions perform every file operation.
    const { data: row } = await grantDocumentFixtureClient()
      .from("organizations")
      .select("profile,updated_at")
      .eq("user_id", org)
      .maybeSingle()
    const change = updateRoadmapSection(row.profile, "chat-document-" + runId, {
      title: "Volunteer briefing",
      isPublic: false,
      content: "<p>Bring gloves " + randomUUID() + ".</p>",
    })
    expect(
      await grantDocumentAdminFixtureClient(org).rpc("commit_roadmap_profile", {
        p_org: org,
        p_expected_updated_at: row.updated_at,
        p_profile: change.nextProfile,
        p_support: false,
        p_require_storage: true,
      })
    ).toMatchObject({ data: true, error: null })
    const prepared = await grantDocumentAdminFixtureClient(org).rpc(
      "private_editor_pdf_source",
      { p_org: org, p_actor: org, p_canvas: null, p_run: runId }
    )
    expect(prepared).toMatchObject({
      data: {
        state: "saved",
        evidence: { sourceKind: "private_editor", actorId: org, runId },
      },
      error: null,
    })
    const stage = grantDocumentAdminFixtureClient(org)
    const issuerHeader = `set local role service_role;set local request.jwt.claim.role='service_role';set local request.headers='{"x-coach-house-actor-id":"${org}"}';`
    expect(
      sql(`begin;
    insert into public.workspace_chat_attachments(org_id,actor_id,conversation_id,name,content,created_at)
      select '${org}','${org}',id,'notes.csv','a,b',created_at from public.workspace_ai_runs where id='${runId}';
    ${issuerHeader}
    select public.private_editor_pdf_source('${org}','${org}',null,'${runId}') is null;rollback;`)
    ).toBe("t")
    const pdf = await exportManagedDocument(scope, "pdf")
    if ("error" in pdf) throw Error(pdf.error)
    expect(pdf.fileVersions).toBe("edit")
    expect(
      sql(
        `select count(*) from public.generated_grant_pdfs where run_id='${runId}'`
      )
    ).toBe("0")
    const digest = createHash("sha256").update(pdf.bytes).digest("hex")
    const save = await saveManagedDocumentPdfVersion({
      ...scope,
      expectedSourceRevision: pdf.provenance.sourceRevision,
    })
    if ("error" in save) throw Error(save.error)
    expect(save.version.sha256).toBe(digest)
    const { fileId, versionId } = save.version
    expect(
      await stage.rpc("read_saved_generated_grant_pdf", {
        p_org: org,
        p_actor: org,
        p_file: fileId,
        p_version: versionId,
      })
    ).toMatchObject({ error: { code: "42501" } })
    const deck = await exportManagedDocument(scope, "pptx")
    if ("error" in deck) throw Error(deck.error)
    expect(deck.fileVersions).toBe("edit")
    const deckAddress = { ...scope, expectedSourceRevision: deck.provenance.sourceRevision }
    const savedDeck = await saveManagedDocumentPptxVersion(deckAddress)
    if ("error" in savedDeck) throw Error(savedDeck.error)
    expect(await saveManagedDocumentPptxVersion(deckAddress)).toEqual(savedDeck)
    const deckRef = { organizationId: org, fileId: savedDeck.version.fileId, versionId: savedDeck.version.versionId }
    expect(await stage.rpc("read_saved_generated_grant_file", {
      p_format: "pptx", p_org: org, p_actor: org, p_file: deckRef.fileId, p_version: deckRef.versionId,
    })).toMatchObject({ error: { code: "42501" } })
    const facts = JSON.parse(
      sql(
        `select request_context from public.document_file_versions where id='${versionId}'`
      )
    )
    expect(facts).toMatchObject({
      sourceKind: "private_editor",
      runId,
      renderer: "pdf-lib",
      template: "managed-document-text",
      templateVersion: 2,
      sourceDigest: prepared.data.digest,
    })
    expect(
      await saveManagedDocumentPdfVersion({
        ...scope,
        expectedSourceRevision: "0".repeat(64),
      })
    ).toHaveProperty("error")
    expect(
      await saveManagedDocumentPdfVersion({
        ...scope,
        expectedSourceRevision: pdf.provenance.sourceRevision,
      })
    ).toEqual(save)
    const ref = { organizationId: org, fileId, versionId }
    const sectionId = "chat-document-" + runId
    const page = { organizationId: org, sectionId, limit: 1 }
    const read = async () => {
      const reopenedDeck = await openSavedDocumentPptxVersion(deckRef)
      if ("error" in reopenedDeck) throw Error(reopenedDeck.error)
      expect(Buffer.from(reopenedDeck.bytes)).toEqual(Buffer.from(deck.bytes))
      expect(JSON.stringify(await listSavedDocumentPptxVersions(page))).toContain(deckRef.versionId)

      const opened = await openSavedDocumentPdfVersion(ref)
      if ("error" in opened) throw Error(opened.error)
      expect(Buffer.from(opened.bytes)).toEqual(Buffer.from(pdf.bytes))
      expect(opened.version.sha256).toBe(digest)
      expect(opened.filename).toBe(`document-${versionId}.pdf`)
      expect(
        JSON.stringify(await listSavedDocumentPdfVersions(page))
      ).toContain(versionId)
    }
    await read()
    // Recreating the same section ID must never revive a prior source.
    expect(
      sql(`begin;
    select updated_at as previous, profile as original, jsonb_set(profile,'{roadmap,sections}',(
      select coalesce(jsonb_agg(s),'[]') from jsonb_array_elements(profile#>'{roadmap,sections}') s where s->>'id'<>'${sectionId}')) as removed
      from public.organizations where user_id='${org}' \\gset
    ${issuerHeader}
    select public.commit_roadmap_profile('${org}',:'previous',:'removed',false,true);
    select updated_at as after_remove from public.organizations where user_id='${org}' \\gset
    select public.commit_roadmap_profile('${org}',:'after_remove',:'original',false,true);
    select public.private_editor_pdf_source('${org}','${org}',null,'${runId}') is null;rollback;`)
    ).toBe("t\nt\nt")
    const other = sql(
      `select member_id from public.organization_memberships where org_id='${org}' and role='member' and member_id<>'${org}' limit 1`
    )
    expect(other).toMatch(/^[a-f0-9-]{36}$/)
    const header = (actor: string) =>
      `set role service_role;set request.jwt.claim.role='service_role';set request.headers='{"x-coach-house-actor-id":"${actor}"}';`
    expect(
      sql(`${header(other)}
    do $check$ begin
      perform public.read_saved_private_editor_file('pdf','${org}','${other}','${fileId}','${versionId}');
      raise exception 'other member reopened a private saved version';
    exception when insufficient_privilege then null; end $check$;
    select jsonb_array_length(public.list_saved_private_editor_files('pdf','${org}','${other}','${sectionId}',null,1)->'versions');`)
    ).toBe("0")
    const root = sql(
      `select target#>>'{conversation,id}' from public.workspace_ai_runs where id='${runId}'`
    )
    expect(
      sql(`${header(org)}
    select public.manage_workspace_research_conversation('${org}','${org}',null,'${root}','delete',
      (public.manage_workspace_research_conversation('${org}','${org}',null,'${root}','read')->>'revision')::bigint)->>'deleted'`)
    ).toBe("true")
    await read()
    const { data: current } = await grantDocumentFixtureClient()
      .from("organizations")
      .select("profile,updated_at")
      .eq("user_id", org)
      .maybeSingle()
    expect(
      current.profile.roadmap.sections.some(
        (s: { id: string }) => s.id === sectionId
      )
    ).toBe(true)
    const profile = {
      ...current.profile,
      roadmap: {
        ...current.profile.roadmap,
        sections: current.profile.roadmap.sections.filter(
          (s: { id: string }) => s.id !== sectionId
        ),
      },
    }
    expect(
      await grantDocumentAdminFixtureClient(org).rpc("commit_roadmap_profile", {
        p_org: org,
        p_expected_updated_at: current.updated_at,
        p_profile: profile,
        p_support: false,
        p_require_storage: true,
      })
    ).toMatchObject({ data: true, error: null })
    expect(await openSavedDocumentPptxVersion(deckRef)).toHaveProperty("error")
    const denied = await openSavedDocumentPdfVersion(ref)
    expect(denied).toHaveProperty("error")
    expect(denied).not.toHaveProperty("bytes")
    const deniedList = await listSavedDocumentPdfVersions(page)
    expect(JSON.stringify(deniedList)).not.toContain(versionId)
    expect(
      "error" in deniedList ||
        ("versions" in deniedList && deniedList.versions.length === 0)
    ).toBe(true)
  },
  60000
)
