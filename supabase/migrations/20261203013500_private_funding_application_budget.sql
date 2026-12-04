begin;

-- The editable budget is the saved match's FundingNeed. Authorize its private
-- application and original inputs in the same transaction as every read or CAS.
create function public.manage_funding_application_budget(
  p_action text,p_org_id uuid,p_actor_id uuid,p_match_id uuid,p_resource_id uuid,
  p_revision integer,p_canvas_id text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  match_row public.organization_resource_opportunity_matches;
  command_result jsonb;
  selected jsonb;
begin
  if p_action is null or p_action not in ('list','put') then
    raise exception 'Unsupported budget action' using errcode='22023';
  end if;
  perform public.assert_funding_application_destination(p_org_id,p_actor_id,p_match_id,p_resource_id,p_revision,p_canvas_id,p_action='put');
  select * into strict match_row from public.organization_resource_opportunity_matches
   where id=p_match_id and org_id=p_org_id and resource_id=p_resource_id
     and resource_revision=p_revision and status='saved' and opportunity_id is not null for share nowait;
  if p_action='put' and (jsonb_typeof(p_payload) is distinct from 'array'
      or jsonb_array_length(p_payload)<>1 or p_payload->0->'notice'->>'externalId' is distinct from match_row.external_id
      or p_payload->0->>'expectedUpdatedAt' is null or p_payload->0 ? 'insertOnly') then
    raise exception 'Invalid budget review' using errcode='22023';
  end if;
  command_result:=public.manage_resource_opportunity_matches(p_action,p_org_id,p_actor_id,p_resource_id,p_revision,p_canvas_id,
    case when p_action='list' then jsonb_build_object('externalIds',jsonb_build_array(match_row.external_id)) else p_payload end);
  select value into strict selected from jsonb_array_elements(command_result->'matches') where value->>'id'=p_match_id::text;
  return jsonb_build_object('matches',jsonb_build_array(selected),'opportunity',null);
end $$;
revoke all on function public.manage_funding_application_budget(text,uuid,uuid,uuid,uuid,integer,text,jsonb) from public,anon,authenticated;
grant execute on function public.manage_funding_application_budget(text,uuid,uuid,uuid,uuid,integer,text,jsonb) to service_role;
commit;
