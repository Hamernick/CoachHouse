begin;
-- Keep terminal accounting and signed source bindings identical for every
-- grant-derived output. Resolve the eligible document type from the saved run.
do $migration$
declare
  definition text; source_hash text;
  markers constant text := '''Grant canvas proposal prepared.'',''Grant notice comparison prepared.''';
  end_of_request constant text := E'\n  )\n    or run.provider_response_id';
  email_request constant text := $request$ or
    (p_payload->>'replyText'='Fundraising email draft prepared.' and btrim(regexp_replace(run.prompt,'[[:space:]]+',' ','g')) ~* '^(please )?(draft|write|create|prepare) (a )?fundraising email (using|from|based on) (those|these|the (previous|saved)) grants\.gov notices[.!?]?$')$request$;
  ready constant text := $ready$return jsonb_build_object('state','ready','runId',p_id)||source;$ready$;
  suffix constant text := E'\n  end if;\n  if p_action is distinct from ''result''';
begin
  select pg_get_functiondef(oid),md5(prosrc) into definition,source_hash from pg_proc
    where oid='public.manage_workspace_ai_grant_plan(text,uuid,uuid,uuid,jsonb)'::regprocedure;
  if source_hash is distinct from '4d98e44dc5fa817eadcfce7f0ef571c0' or position(markers in definition)=0
    or position(end_of_request in definition)=0 or position(ready||suffix in definition)=0 then
    raise exception 'Expected the verified public grant output writer';
  end if;
  definition:=replace(replace(definition,markers,markers||',''Fundraising email draft prepared.'''),end_of_request,email_request||end_of_request);
  execute replace(definition,ready||suffix,$evidence$
    if exists(select 1 from public.workspace_ai_runs r where r.id=p_id and r.proposal::jsonb->>'summary'='Fundraising email draft prepared.') then
      source:=source||jsonb_build_object('documentKind','fundraising_email');
    end if;
    $evidence$||ready||suffix);

  select pg_get_functiondef(oid),md5(prosrc) into definition,source_hash from pg_proc
    where oid='public.manage_saved_public_grant_document(text,uuid,uuid,uuid,text,text,timestamptz,jsonb,boolean)'::regprocedure;
  if source_hash is distinct from 'dc420b58fe84d897d20a640f220c1848' then raise exception 'Expected private grant document receipt writer'; end if;
  -- Document creation, retry and reopen require an eligible original output.
  -- The existing destination CAS, editor ACL, tombstone and private-state checks
  -- still govern the canonical section and its subsequent human edits.
  definition:=replace(definition,'declare org public.organizations;', 'declare expected_title text; org public.organizations;');
  definition:=replace(definition,'perform 1 from public.workspace_ai_runs r join public.workspace_ai_public_grant_plans',
    $title$select case r.proposal::jsonb->>'summary' when 'Grant planning draft prepared.' then 'Grant pursuit plan'
       when 'Fundraising email draft prepared.' then 'Help us prepare for grant opportunities' end into expected_title
     from public.workspace_ai_runs r join public.workspace_ai_public_grant_plans$title$);
  definition:=replace(definition,$old$r.proposal::jsonb->>'summary'='Grant planning draft prepared.' for share of r$old$,
    $new$r.proposal::jsonb->>'summary' in ('Grant planning draft prepared.','Fundraising email draft prepared.') for share of r$new$);
  definition:=replace(definition,'if not found then raise exception ''Grant document unavailable''','if not found or expected_title is null then raise exception ''Grant document unavailable''');
  execute replace(definition,'p_section->>''title'' is distinct from ''Grant pursuit plan''','p_section->>''title'' is distinct from expected_title');
end $migration$;
commit;
