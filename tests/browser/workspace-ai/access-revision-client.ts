// Preserve the real PostgREST/Realtime SDK protocol. Only this opt-in fixture
// resolves its requests to the controlled loopback endpoint.
import { createClient } from "@supabase/supabase-js"
export function createSupabaseBrowserClient() {
  if (!location.search.includes("access-realtime")) throw Error("Remote access fixture is disabled")
  return createClient(location.origin + "/__fixture/access-api", "fixture-browser-key", {
    auth: {persistSession: false, autoRefreshToken: false},
    realtime: {reconnectAfterMs: () => 100},
  })
}
