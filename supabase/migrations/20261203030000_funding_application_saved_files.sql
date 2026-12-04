begin;

-- References share the existing attachment lifecycle. Resolve the immutable file
-- type and current source access before returning a name, revision or bytes.
create function public.manage_funding_application_saved_file(
  p_action text, p_org uuid, p_actor uuid, p_match uuid, p_resource uuid,
  p_revision integer, p_canvas text, p_file uuid default null, p_version uuid default null,
  p_after uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  item record;
  receipt jsonb;
  output jsonb := '[]';
  result jsonb;
  is_attached boolean;
  last_visible uuid;
begin
  if p_action is null or p_action not in ('choices','list','attach','open','remove') then
    raise exception 'Unknown attachment action' using errcode='22023';
  end if;
  perform public.assert_funding_application_destination(p_org,p_actor,p_match,p_resource,p_revision,p_canvas,
    p_action in ('choices','attach','remove'));
  if (p_action in ('list','choices') and (p_file is not null or p_version is not null)) or
    (p_action not in ('list','choices') and (p_file is null or p_version is null or p_after is not null)) then
    raise exception 'Invalid attachment selection' using errcode='22023';
  end if;
  if p_action='remove' then
    delete from public.funding_application_pdf_attachments where org_id=p_org and actor_id=p_actor
      and match_id=p_match and file_id=p_file and version_id=p_version;
    return jsonb_build_object('removed',true);
  end if;

  for item in
    select g.file_id,g.version_id,g.format,v.sequence,section->>'title' as title,
      (a.version_id is not null) as attached
    from public.generated_grant_pdfs g
    join public.document_file_versions v on v.file_id=g.file_id and v.id=g.version_id
    join public.organizations org on org.user_id=g.org_id
    cross join lateral jsonb_array_elements(org.profile#>'{roadmap,sections}') section
    left join public.funding_application_pdf_attachments a on a.match_id=p_match and a.actor_id=p_actor
      and a.org_id=p_org and a.file_id=g.file_id and a.version_id=g.version_id
    where g.org_id=p_org and g.actor_id=p_actor and g.source_removed_at is null
      and section->>'id'='chat-document-'||g.run_id::text
      and (p_after is null or g.version_id>p_after)
      and (p_file is null or (g.file_id=p_file and g.version_id=p_version))
      and (p_action not in ('open','list') or a.version_id is not null)
      and (p_action<>'choices' or a.version_id is null)
    order by g.version_id
  loop
    begin
      receipt:=public.read_saved_generated_grant_file(item.format,p_org,p_actor,item.file_id,item.version_id);
    exception when insufficient_privilege then
      if p_action in ('choices','list') then continue; end if;
      raise;
    end;
    if receipt->>'state' is distinct from 'committed' or receipt->>'fileId' is distinct from item.file_id::text
      or receipt->>'versionId' is distinct from item.version_id::text then
      raise exception 'File version unavailable' using errcode='42501';
    end if;
    result:=jsonb_build_object('fileId',item.file_id,'versionId',item.version_id,'format',item.format,
      'sequence',item.sequence,'title',coalesce(nullif(item.title,''),'Grant document'),'sha256',receipt->>'sha256');
    if p_action in ('choices','list') then
      if jsonb_array_length(output)=10 then
        return jsonb_build_object('files',output,'after',last_visible);
      end if;
      output:=output||jsonb_build_array(result);
      last_visible:=item.version_id;
    else
      if p_action='attach' then
        insert into public.funding_application_pdf_attachments(org_id,actor_id,match_id,file_id,version_id)
          values(p_org,p_actor,p_match,p_file,p_version) on conflict do nothing;
      else
        select true into is_attached from public.funding_application_pdf_attachments where
          org_id=p_org and actor_id=p_actor and match_id=p_match and file_id=p_file and version_id=p_version for share nowait;
        if is_attached is distinct from true then raise exception 'Attachment unavailable' using errcode='42501'; end if;
      end if;
      return result;
    end if;
  end loop;
  if p_action in ('choices','list') then return jsonb_build_object('files',output,'after',null); end if;
  raise exception 'Attachment unavailable' using errcode='42501';
end $$;

revoke all on function public.manage_funding_application_saved_file(text,uuid,uuid,uuid,uuid,integer,text,uuid,uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.manage_funding_application_saved_file(text,uuid,uuid,uuid,uuid,integer,text,uuid,uuid,uuid)
  to service_role;
commit;
