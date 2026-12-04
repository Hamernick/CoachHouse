begin;
alter table public.organization_workspace_pages add column public_expires_at timestamptz
  check(public_expires_at is null or isfinite(public_expires_at));

create function public.workspace_page_public_expiry(p_draft jsonb,p_previous timestamptz,p_now timestamptz)
returns timestamptz language plpgsql immutable set search_path='' as $$
declare expires_at timestamptz;
begin
 if not (p_draft ? 'publicExpiresAt') then
   return case when p_previous>p_now then p_previous end;
 end if;
 if p_draft->'publicExpiresAt'='null'::jsonb then return null;end if;
 if jsonb_typeof(p_draft->'publicExpiresAt') is distinct from 'string'
   or p_draft->>'publicExpiresAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$' then
   raise exception 'Invalid public link expiry' using errcode='22023';end if;
 expires_at:=(p_draft->>'publicExpiresAt')::timestamptz;
 if expires_at<=p_now then raise exception 'Public link expiry must be in the future' using errcode='22023';end if;
 return expires_at;
exception when invalid_datetime_format or datetime_field_overflow or invalid_time_zone_displacement_value then
 raise exception 'Invalid public link expiry' using errcode='22023';
end $$;
revoke all on function public.workspace_page_public_expiry(jsonb,timestamptz,timestamptz) from public,anon,authenticated,service_role;

-- Use the existing locked publication write, after exact retry and revision
-- checks. All asset, form, canvas and source owners still enclose this write.
do $migration$
declare definition text; marker text;
begin
 definition:=pg_get_functiondef('public.commit_workspace_page_without_images(uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,timestamptz,jsonb,jsonb,uuid)'::regprocedure);
 marker:='  update public.organization_workspace_pages set';
 if strpos(definition,marker)=0 then raise exception 'Unknown publication commit owner';end if;
 execute replace(definition,marker,marker||$change$
    public_expires_at=case when p_intent='publish' then public.workspace_page_public_expiry(p_draft,page.public_expires_at,stamp)
      when p_intent='make_private' then null else public_expires_at end,
    link_id=case when p_intent='publish' and page.published_at is not null and
      (page.visibility='private' or page.public_expires_at<=stamp) then gen_random_uuid() else link_id end,
$change$);
 -- Page HTML, metadata, public form versions, logo, image and document
 -- downloads all resolve their public audience through this same owner.
 definition:=pg_get_functiondef('public.read_workspace_page_public_before_closure(text,uuid)'::regprocedure);
 marker:='and page.visibility=''public'' and page.published_snapshot is not null';
 if strpos(definition,marker)=0 then raise exception 'Unknown public page reader';end if;
 execute replace(definition,marker,marker||' and (page.public_expires_at is null or clock_timestamp()<page.public_expires_at)');

 -- Preserve the independent signed-in guest publication while rotating only
 -- the public URL. A changed expiry is a new public grant for restore replay.
 definition:=pg_get_functiondef('public.guard_workspace_publication_generation()'::regprocedure);
 marker:='new.published_snapshot is distinct from old.published_snapshot or new.link_id is distinct from old.link_id';
 if strpos(definition,marker)=0 then raise exception 'Unknown public grant generation owner';end if;
 definition:=replace(definition,marker,marker||' or new.public_expires_at is distinct from old.public_expires_at');
 marker:='new.guest_snapshot is distinct from old.guest_snapshot or new.link_id is distinct from old.link_id';
 if strpos(definition,marker)=0 then raise exception 'Unknown guest grant generation owner';end if;
 execute replace(definition,marker,'new.guest_snapshot is distinct from old.guest_snapshot or (new.link_id is distinct from old.link_id and not
   (new.visibility=''public'' and old.published_at is not null and (old.visibility=''private'' or coalesce(old.public_expires_at<=clock_timestamp(),false))))');
end $migration$;

-- The application can send a scheduled publication only to a database that
-- has installed the deadline checks. Canonical locks and receipts stay in
-- commit_workspace_page. Unscheduled publishers continue to use that RPC.
create function public.publish_workspace_page_with_expiry(
 p_actor_id uuid,p_org_id uuid,p_page_id uuid,p_operation_id uuid,p_operation_hash text,
 p_expected_revision integer,p_intent text,p_draft jsonb,p_snapshot jsonb,p_expected_graph jsonb,
 p_expected_org_updated_at timestamptz,p_expected_drive_sources jsonb default '[]',
 p_expected_profile jsonb default null,p_canvas_id uuid default null,p_image_assets jsonb default '[]',
 p_document_assets jsonb default '[]',p_form_versions jsonb default '[]'
) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if p_intent is distinct from 'publish' or not coalesce(p_draft ? 'publicExpiresAt',false) then
   raise exception 'Scheduled publication required' using errcode='22023';
 end if;
 return public.commit_workspace_page(p_actor_id,p_org_id,p_page_id,p_operation_id,p_operation_hash,
   p_expected_revision,p_intent,p_draft,p_snapshot,p_expected_graph,p_expected_org_updated_at,
   p_expected_drive_sources,p_expected_profile,p_canvas_id,p_image_assets,p_document_assets,p_form_versions);
end $$;
revoke all on function public.publish_workspace_page_with_expiry(uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,timestamptz,jsonb,jsonb,uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.publish_workspace_page_with_expiry(uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,timestamptz,jsonb,jsonb,uuid,jsonb,jsonb,jsonb) to service_role;
commit;
