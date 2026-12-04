begin;

-- Counts belong to the saved page across publications. Keep no visitor identifiers.
create table public.workspace_page_view_counts (
  page_id uuid primary key references public.organization_workspace_pages(id) on delete cascade,
  views bigint not null check (views >= 0)
);
alter table public.workspace_page_view_counts enable row level security;
revoke all on public.workspace_page_view_counts from public, anon, authenticated, service_role;

create function public.record_workspace_page_view(p_organization_slug text, p_link_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- The existing reader checks the public handle, publication, expiry and closure.
  if public.read_workspace_page_public(p_organization_slug, p_link_id) is null then
    return;
  end if;

  insert into public.workspace_page_view_counts as counts(page_id, views)
    select page.id, 1 from public.organization_workspace_pages page
    join public.organizations org on org.user_id = page.org_id
    where org.public_slug = p_organization_slug and page.link_id = p_link_id
    on conflict (page_id) do update set views = counts.views + 1;
end
$$;
revoke all on function public.record_workspace_page_view(text, uuid) from public, anon, authenticated;
grant execute on function public.record_workspace_page_view(text, uuid) to service_role;

commit;
