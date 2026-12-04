import { revalidateWorkspaceCanvasAccess } from "@/features/workspace-management/canvas-access-actions"

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 })
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return new Response(null, { status: 415 })
  }
  const input: unknown = await request.json().catch(() => null)
  const result = await revalidateWorkspaceCanvasAccess(input)
  return Response.json(result, { headers: { "Cache-Control": "private, no-store" } })
}
