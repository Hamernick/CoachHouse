-- An exact rejection from the initial Agents create means that no session was
-- opened. Keep the input claim and its provider evidence. This is not a usage report.
begin;
do $migration$
declare
  current_definition text;
  anchor text := '   prior:=binding->''receipts''->field;';
  replacement text := $body$
   prior:=binding->'receipts'->field;
   if p_payload ? 'createRejection' then
     -- The enclosing service-role command checked actor/identity and holds the
     -- policy and run locks. A lost response, existing session, or partial prior
     -- receipt has no path into this transition.
     if p_action <> 'bind' or field <> 'input' or parent_id is not null or identity->>'turn' is distinct from '1'
       or p_payload->>'transport' is distinct from 'unknown'
       or coalesce(p_payload->>'providerRequestId','') !~ '^req_[A-Za-z0-9_-]{1,190}$'
       or p_payload->>'providerSessionId' is not null or p_payload->>'rootTurnId' is not null
       or r.provider_response_id is not null or binding->>'rootTurnId' is not null
       or managed#>>'{dispatch,input,kind}' is distinct from 'start'
       or r.task is distinct from 'plan' or r.target->>'runtime' is distinct from 'managed_chat'
       or r.max_credits is distinct from 0 or r.max_provider_microdollars is not null
       or managed#>>'{accounting,staging,environment}' is distinct from 'staging'
       or coalesce(managed#>>'{accounting,staging,providerProjectId}','') !~ '^proj_[A-Za-z0-9_-]{1,190}$'
       or p_payload->'createRejection' is distinct from jsonb_build_object('httpStatus',400,'code','invalid_json_schema',
          'providerProjectId',managed#>>'{accounting,staging,providerProjectId}')
     then raise exception 'Invalid rejected create evidence' using errcode='22023'; end if;
     receipt:=receipt || jsonb_build_object('createRejection',p_payload->'createRejection');
     if prior=receipt and r.status='failed' and r.settled_at is not null and r.charged_credits=0 then
       return jsonb_build_object('state','recorded','runId',p_id,'createRejected',true);
     end if;
     if prior is not null or r.status not in ('running','reserved') or r.settled_at is not null or r.charged_credits is not null
       or coalesce(r.provider_microdollars,0) <> 0 or r.proposal is not null
       or exists (select 1 from public.workspace_ai_result_receipts where run_id=p_id)
     then raise exception 'Managed create already has a disposition' using errcode='22023'; end if;
     binding:=jsonb_set(binding,'{receipts,input}',receipt);
     update public.workspace_ai_runs set status='failed',settled_at=clock_timestamp(),charged_credits=0,
       usage=jsonb_set(usage,'{managed,binding}',binding) where id=p_id;
     return jsonb_build_object('state','recorded','runId',p_id,'createRejected',true);
   end if;
   if p_action='bind' and (binding#>'{receipts,input}') ? 'createRejection' then raise exception 'Managed create was rejected' using errcode='22023'; end if;
$body$;
begin
  -- Some installations call the original receipt writer directly. Others route
  -- native-context operations through a wrapper around that same writer.
  select pg_get_functiondef(p.oid) into strict current_definition
    from pg_proc p where p.oid in (
      to_regprocedure('public.manage_workspace_ai_conversation_before_native(text,uuid,uuid,uuid,jsonb)'),
      to_regprocedure('public.manage_workspace_ai_conversation(text,uuid,uuid,uuid,jsonb)'))
    and strpos(p.prosrc,anchor)>0;
  if (length(current_definition)-length(replace(current_definition,anchor,'')))/length(anchor) <> 1 then
    raise exception 'Unexpected managed conversation receipt implementation';
  end if;
  execute replace(current_definition,anchor,replacement);
end;
$migration$;
commit;
