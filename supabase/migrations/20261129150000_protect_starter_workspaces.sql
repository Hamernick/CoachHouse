begin;

-- Run after catalog preservation so older clients can still save a canvas
-- without supplying the catalog. Preserve existing legacy tombstones.
create function public.guard_starter_workspace_catalog() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.state#>>'{workspaceCatalog,defaultDeleted}' = 'true' and
     (tg_op = 'INSERT' or old.state#>>'{workspaceCatalog,defaultDeleted}' is distinct from 'true') then
    raise exception 'Starting workspaces cannot be deleted.' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and exists (
    select 1 from jsonb_array_elements(old.state#>'{workspaceCatalog,entries}') entry
    where lower(entry->>'id') in ('15ef1a52-7afd-4a82-8dfb-9dc90aa6d401',
      '15ef1a52-7afd-4a82-8dfb-9dc90aa6d402', '15ef1a52-7afd-4a82-8dfb-9dc90aa6d403')
    and not exists (select 1 from jsonb_array_elements(new.state#>'{workspaceCatalog,entries}') kept
                    where kept->>'id' = entry->>'id')
  ) then
    raise exception 'Starting workspaces cannot be deleted.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_starter_workspace_catalog() from public, anon, authenticated, service_role;
create trigger guard_starter_workspace_catalog after insert or update of state on public.organization_workspace_boards
  for each row execute function public.guard_starter_workspace_catalog();

-- Custom canvas deletion updates catalog entries. Removing the entire board
-- belongs to organization retirement, which runs through a privileged path.
create policy preserve_workspace_board_for_users on public.organization_workspace_boards
  as restrictive for delete to authenticated using (false);

commit;
