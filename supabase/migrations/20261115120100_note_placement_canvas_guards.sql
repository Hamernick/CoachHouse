-- Two bounded corrections; previously applied placement migration is immutable.
begin;
-- Reject the legacy-looking string alias: only JSON null denotes default.
alter function public.organization_note_placement_command(uuid,jsonb) rename to organization_note_placement_command_before_canvas_guard;
revoke all on function public.organization_note_placement_command_before_canvas_guard(uuid,jsonb) from public,anon,authenticated,service_role;
create function public.organization_note_placement_command(p_actor_id uuid,p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if p_command->'canvasId'='"default"'::jsonb then
  raise exception 'Default canvas requires null identity' using errcode='22023'; end if;
 return public.organization_note_placement_command_before_canvas_guard(p_actor_id,p_command);
end $$;
revoke all on function public.organization_note_placement_command(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.organization_note_placement_command(uuid,jsonb) to service_role;
create or replace function public.guard_independent_note_board() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op<>'DELETE' and exists(select 1 from public.independent_note_occurrences(new.state)n where
  n.particle#>>'{data,widget,source,kind}'='organization_note'
  or exists(select 1 from public.organization_note_placements p where p.org_id=new.org_id and p.id::text=n.particle->>'id')) then
  raise exception 'Use the note placement command' using errcode='42501'; end if;
 -- Canvas removal cannot silently discard an active placement. Unlink first.
 if tg_op in('UPDATE','DELETE') and exists(select 1 from public.organization_note_placements p where p.org_id=old.org_id and not p.removed and
  (tg_op='DELETE' or (p.canvas_id='default' and coalesce(new.state#>'{workspaceCatalog,defaultDeleted}','false'::jsonb)='true'::jsonb) or (p.canvas_id<>'default' and not exists(select 1 from jsonb_array_elements(coalesce(new.state#>'{workspaceCatalog,entries}','[]'))e where e->>'id'=p.canvas_id)))) then
  raise exception 'Remove note placements before removing their canvas' using errcode='42501'; end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
commit;
