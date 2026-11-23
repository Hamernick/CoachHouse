import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/supabase"

type Client = SupabaseClient<Database, "public">

export function loadModuleDetailRows(primary: Client, supabase: Client, userId: string, moduleIds: string[]) {
  return Promise.all([
    primary
      .from("module_content" satisfies keyof Database["public"]["Tables"])
      .select("module_id, video_url, resources, homework")
      .in("module_id", moduleIds)
      .returns<Array<{ module_id: string; video_url: string | null; resources: unknown; homework: unknown }>>(),
    primary
      .from("module_assignments" satisfies keyof Database["public"]["Tables"])
      .select("module_id, schema, complete_on_submit")
      .in("module_id", moduleIds)
      .returns<Array<{ module_id: string; schema: unknown; complete_on_submit: boolean | null }>>(),
    supabase
      .from("assignment_submissions" satisfies keyof Database["public"]["Tables"])
      .select("module_id, answers, status, updated_at")
      .eq("user_id", userId)
      .in("module_id", moduleIds)
      .returns<Array<{ module_id: string; answers: unknown; status: string | null; updated_at: string | null }>>(),
  ])
}

// Scope the batch to one timeline request and its signed-in client. Each class
// receives only its own rows. Keep IN filters bounded for larger catalogs.
export function timelineModuleDetails(client: Client, userId: string, ids: string[]) {
  const modules = [...new Set(ids)]
  const batches = new Map<string, number>()
  const results = new Map<number, ReturnType<typeof loadModuleDetailRows>>()
  modules.forEach((id, index) => batches.set(id, Math.floor(index / 60)))
  return async (classIds: string[]) => {
    const wanted = new Set(classIds)
    const indexes = new Set(classIds.flatMap(id => batches.has(id) ? [batches.get(id)!] : []))
    const rows = await Promise.all([...indexes].map(index => {
      let pending = results.get(index)
      if (!pending) {
        pending = loadModuleDetailRows(client, client, userId, modules.slice(index * 60, (index + 1) * 60))
        results.set(index, pending)
      }
      return pending
    }))
    function collect<T extends { module_id: string }>(parts: { data: T[] | null; error: { code: string; message: string } | null }[]) {
      return { data: parts.flatMap(part => part.data ?? []).filter(row => wanted.has(row.module_id)),
        error: parts.find(part => part.error)?.error ?? null }
    }
    return [collect(rows.map(row => row[0])), collect(rows.map(row => row[1])), collect(rows.map(row => row[2]))] as const
  }
}
