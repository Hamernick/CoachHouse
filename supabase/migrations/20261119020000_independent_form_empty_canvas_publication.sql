-- Preserve a genuinely absent graph when publishing the first independent form.
-- JSON null would concatenate into an array and fail the existing graph CAS.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $migration$
declare target regprocedure := 'public.commit_workspace_page_without_images(uuid,uuid,uuid,uuid,text,integer,text,jsonb,jsonb,jsonb,timestamptz,jsonb,jsonb,uuid)'::regprocedure;
 definition text; prior record;
 old_fragment text := $old$jsonb_build_object('particleGraph',board_graph),p_actor_id)->'particleGraph';$old$;
 new_fragment text := $new$case when board_graph is null then '{}'::jsonb else jsonb_build_object('particleGraph',board_graph) end,p_actor_id)->'particleGraph';$new$;
begin
 select oid,proowner,proacl,proconfig into prior from pg_proc where oid=target;
 definition:=pg_get_functiondef(target);
 if md5(definition) not in ('82ba1afdc8876cd7873818ec7183489d','35f264908433777119405eb388d93dc4') or prior.proowner::regrole::text<>'postgres'
  or prior.proacl::text<>'{postgres=X/postgres}' or prior.proconfig is distinct from array['search_path=""'] then
  raise exception 'Unexpected independent-form publication predecessor';
 end if;
 if md5(definition)='35f264908433777119405eb388d93dc4' then return; end if;
 if (length(definition)-length(replace(definition,old_fragment,'')))/length(old_fragment)<>1 then
  raise exception 'Publication projection fence changed';
 end if;
 execute replace(definition,old_fragment,new_fragment);
 if md5(pg_get_functiondef(target))<>'35f264908433777119405eb388d93dc4' or not exists(select 1 from pg_proc p
  where p.oid=prior.oid and p.proowner=prior.proowner and p.proacl is not distinct from prior.proacl
   and p.proconfig is not distinct from prior.proconfig) then
  raise exception 'Publication identity or privileges changed';
 end if;
end $migration$;
commit;
