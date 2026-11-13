\set ON_ERROR_STOP on
-- Synthetic actors/Storage shapes come from the established sharing fixture.
-- Actual intake, closure, suppression, primary-authority and conflict functions
-- are loaded unchanged. No lifecycle/provider activation is emulated.
\ir organization-closure-fixture.sql
\ir ../migrations/20261103080000_organization_closure_restore_replay.sql
\ir ../migrations/20261103090000_organization_suppression_capture.sql
\ir ../migrations/20261103100000_organization_suppression_history_replay.sql
\ir ../migrations/20261103110000_organization_form_invitation_suppression.sql
\ir ../migrations/20261103120000_organization_form_reviewer_suppression.sql
\ir ../migrations/20261103130000_organization_form_reviewer_history_replay.sql
\ir ../migrations/20261103140000_organization_form_manager_invalidation.sql
\ir ../migrations/20261103150000_organization_form_primary_manager_suppression.sql
\ir ../migrations/20261103160000_organization_form_primary_authority_fence.sql
\ir ../migrations/20261103230000_organization_closure_read_only.sql
\ir ../migrations/20261103240000_organization_form_business_conflicts.sql
\ir ../migrations/20261113010000_organization_form_response_export.sql

-- Bulk historical records establish pagination/size boundaries without weakening
-- the unchanged canonical per-minute/day intake limits or bypassing assertions.
create function public.fixture_export_seed(n integer,answer_bytes integer default 12) returns void
 language plpgsql as $$
begin
 insert into public.organization_form_responses(version_id,id,original_hash,answers,submitted_at)
 select public.fixture_form_id(80),public.fixture_form_id(10000+i),repeat('b',64),
   jsonb_build_array(jsonb_build_object('questionId',public.fixture_form_id(90),
     'value',lpad(i::text,answer_bytes,'x'))),
   '2020-01-01T00:00:00Z'::timestamptz+(i/3)*interval '1 second'
 from generate_series(1,n) i;
end $$;
