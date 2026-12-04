#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
const bin=execFileSync("pg_config",["--bindir"],{encoding:"utf8"}).trim()
const dir=mkdtempSync(join(tmpdir(),"ch-table-analysis-")),port=String(58000+process.pid%1000)
const env={...process.env,LC_ALL:"C",PGOPTIONS:"-c statement_timeout=10000 -c coach_house.workspace_sharing_fixture=isolated-test-only"}
const run=(name,args,input)=>{const r=spawnSync(join(bin,name),args,{encoding:"utf8",input,env,maxBuffer:32*1024*1024});if(r.status!==0)throw Error(r.stderr||r.stdout);return r.stdout.trim()}
const db="workspace_sharing_fixture_table_analysis",url=`postgresql://postgres@localhost:${port}/${db}`
let started=false
try {
 run("initdb",["-D",dir,"-A","trust","-U","postgres"])
 run("pg_ctl",["-D",dir,"-o",`-F -k /tmp -p ${port}`,"-l",join(dir,"postgres.log"),"-w","start"]);started=true
 run("createdb",["-h","localhost","-p",port,"-U","postgres",db])
 const args=["-XqAt","-v","ON_ERROR_STOP=1","-d",url]
 run("psql",[...args,"-f",resolve("supabase/tests/existing-data-view-composition-fixture.sql")])
 const before=run("psql",args,"select pg_get_functiondef('public.workspace_data_view_command(jsonb)'::regprocedure);")
 run("psql",[...args,"-f",resolve("supabase/migrations/20261111150000_workspace_table_analysis_snapshot.sql")])
 if(run("psql",args,"select pg_get_functiondef('public.workspace_data_view_command(jsonb)'::regprocedure);")!==before)throw Error("Existing reader changed")
 // Install the production dependencies used by canvas-scoped native reads.
 // Other folder, AI and export workflows have their own integration fixtures.
 const section=(filename,start,end)=>{
   const source=readFileSync(resolve("supabase/migrations",filename+".sql"),"utf8")
   const first=source.indexOf(start), last=source.indexOf(end,first+start.length)
   if(first<0 || last<0)throw Error("Missing native table fixture dependency in "+filename)
   return source.slice(first,last)
 }
 run("psql",args,[
   "begin; set local check_function_bodies=off;",
   "alter table public.organization_memberships add column if not exists created_at timestamptz not null default now();",
   section("20261106010000_project_folder_storage","create table public.project_asset_folder_libraries","-- Invoker rights"),
   section("20261106030000_project_folder_grants","alter table public.project_asset_folders","create function public.can_read_project_asset_folder"),
   section("20261107120000_workspace_source_audiences","create table public.workspace_source_audiences","create function public.set_workspace_source_audience"),
   section("20261107120000_workspace_source_audiences","alter function public.project_folder_actor_can","create function public.set_project_folder_workspace_grants"),
   section("20261103230000_organization_closure_read_only","create or replace function public.organization_closure_read_window","create or replace function public.can_read_calendar"),
   section("20261106130000_workspace_particle_origin_readers","create function public.can_read_workspace_particle_origins","revoke all on function public.can_read_workspace_particle_origins"),
   section("20261107180000_workspace_canvas_isolation","alter table public.workspace_source_audiences","create function public.project_workspace_canvas_audience"),
   section("20261107170000_workspace_ai_source_context","create function public.workspace_ai_folder_available","revoke all on function public.workspace_ai_folder_available"),
   section("20260921002000_preserve_document_activity_actor","create or replace function public.organization_activity_actor_id","create or replace function public.record_organization_document_activity"),
   section("20261106140000_workspace_particle_source_write_fence","create function public.workspace_particle_array","-- Compare full records"),
   "commit;"
 ].join("\n"))
 run("psql",[...args,"-f",resolve("supabase/migrations/20261123040000_native_table_field_authority.sql")])
 run("psql",[...args,"-f",resolve("supabase/migrations/20261203015100_native_table_canvas_placement.sql")])
 const test=spawnSync("pnpm",["exec","vitest","run","--no-file-parallelism","tests/acceptance/workspace-table-analysis.test.ts"],{encoding:"utf8",env:{...env,TABLE_ANALYSIS_DATABASE_URL:url,ORGANIZATION_CLOSURE_TEST_DATABASE_URL:url},maxBuffer:32*1024*1024})
 process.stdout.write(test.stdout);process.stderr.write(test.stderr)
 if(test.status!==0)throw Error("Table analysis qualification failed")
 console.log(JSON.stringify({nativeOwnerUnchanged:true,applicationExitCode:0}))
 if(process.env.TABLE_ANALYSIS_RECEIPT)writeFileSync(process.env.TABLE_ANALYSIS_RECEIPT,JSON.stringify({nativeOwnerUnchanged:true,applicationExitCode:0,database:"disposable local PostgreSQL",hostedWrites:false},null,2))
} finally {
 if(started)run("pg_ctl",["-D",dir,"-m","immediate","-w","stop"])
 rmSync(dir,{recursive:true,force:true})
}
