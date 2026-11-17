-- Extend the bounded staging bridge for the existing authorized particle compiler.
-- Keep both CAS checks, actor and closure locks, source guards, and layout-only defaults.
begin;
do $install$
declare
  writer oid := to_regprocedure('public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb,jsonb)');
  definition text;
  fingerprint text;
  canvas text;
  graph_check text;
  legacy_check text;
  write_intent constant text := $intent$coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb->>'x-coach-house-board-write' is distinct from 'particle-compiler-v1'$intent$;
begin
  if writer is null then
    raise exception 'Projection writer missing; install its guarded baseline first';
  end if;

  select md5(prosrc), pg_get_functiondef(oid) into fingerprint, definition
  from pg_proc where oid = writer;
  -- Complete canonical form/note installations already support compiled writes.
  if fingerprint in ('9eb5d6c10dc02deb6e8023b1abeca3c8', '218bc9af0933dc1b5b8a68768b8a56df') then
    return;
  end if;
  if md5(definition) <> 'ab319832fd4ab07eef6bea4afc154fea'
    or not has_function_privilege('service_role', writer, 'EXECUTE')
    or has_function_privilege('anon', writer, 'EXECUTE')
    or has_function_privilege('authenticated', writer, 'EXECUTE') then
    raise exception 'Unexpected projection writer definition or grants';
  end if;

  -- Keep the historical definition byte-for-byte except for these two checks.
  -- Both checks still forbid replacing legacy particles, even with compiler intent.
  foreach canvas in array array['stored,p_state', 'before_canvas,after_canvas'] loop
    graph_check := format('%I->''particleGraph'' is distinct from %I->''particleGraph''', split_part(canvas, ',', 1), split_part(canvas, ',', 2));
    legacy_check := format('%I->''particles'' is distinct from %I->''particles''', split_part(canvas, ',', 1), split_part(canvas, ',', 2));
    if strpos(definition, graph_check || ' or ' || legacy_check) = 0 then
      raise exception 'Expected native graph guard missing';
    end if;
    definition := replace(definition, graph_check || ' or ' || legacy_check,
      format('(%s and (%s)) or %s', graph_check, write_intent, legacy_check));
  end loop;
  definition := replace(definition, 'This bridge owns layout only. A filtered/redacted projection is never a',
    'Layout and compiled graph writes require a full projection. A filtered/redacted projection is never a');
  execute definition;
end
$install$;
commit;
