-- Version admission independently from recovery. Retain the installed policy
-- and every outstanding run's original limits and tariff.
begin;

create function public.workspace_bounded_chat_profile(p_project text, p_mode text, p_profile_id text)
returns jsonb language sql immutable set search_path = '' as $$
  select case p_profile_id
    when 'responses-plain-gpt5mini-v1' then public.workspace_bounded_chat_profile(p_project, p_mode)
    when 'responses-plain-gpt54mini-v1' then jsonb_build_object(
      'id', p_profile_id, 'mode', p_mode, 'providerProjectId', p_project,
      'maxInputTokens', 272000, 'maxOutputTokens', 2048,
      'maximumProviderExposureMicrodollars', 213216, 'maxCredits', 43,
      'tariff', jsonb_build_object(
        'version', p_profile_id, 'model', 'gpt-5.4-mini-2026-03-17',
        'inputMicrodollarsPerMillion', 750000, 'cachedMicrodollarsPerMillion', 75000,
        'outputMicrodollarsPerMillion', 4500000, 'microdollarsPerCredit', 5000))
  end
$$;
revoke all on function public.workspace_bounded_chat_profile(text,text,text) from public,anon,authenticated,service_role;

-- Keep the existing authorization, locking and settlement branches. Older
-- webhook workers omit providerModel and validate only the legacy model.
do $$
declare
  definition text := pg_get_functiondef('public.manage_workspace_bounded_chat(text,uuid,uuid,uuid,jsonb)'::regprocedure);
  admission text := 'public.workspace_bounded_chat_profile(project_id,stripe_mode)';
  recovery text := 'if p_action=''bind'' then';
begin
  if (length(definition) - length(replace(definition, admission, ''))) <> length(admission)
     or (length(definition) - length(replace(definition, recovery, ''))) <> length(recovery) then
    raise exception 'Unexpected bounded Responses command definition';
  end if;
  definition := replace(definition, admission,
    'public.workspace_bounded_chat_profile(project_id,stripe_mode,profile->>''id'')');
  definition := replace(definition, recovery, $body$
    if p_action='settle' and coalesce(p_payload->>'providerModel','gpt-5-mini-2025-08-07')
        is distinct from (run.tariff->>'model') then
      return state||jsonb_build_object('state','denied','reason','receipt_mismatch');
    end if;
    if p_action='bind' then$body$);
  execute definition;
end $$;

commit;
