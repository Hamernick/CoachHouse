-- One pre-normalization project contains a private source alias and unrelated
-- options; the migration must retain its folder and remove the raw disclosure.
insert into public.organization_projects(id,org_id,name,created_by,updated_by,option_settings) values(
 '00000000-0000-4000-8000-000000000987','00000000-0000-4000-8000-000000000701','Legacy placements',
 '00000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000701',
 '{"tags":["retained"],"sprintTypes":[],"assetFolders":{"folders":[{"id":"00000000-0000-4000-8000-000000000988","name":"Legacy folder"}],"placements":[{"fileKey":"organization:00000000-0000-4000-8000-000000000901","folderId":"00000000-0000-4000-8000-000000000988"}]}}');
