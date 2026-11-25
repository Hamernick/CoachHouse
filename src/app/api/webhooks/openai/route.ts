import { handleBoundedResponsesWebhook } from "@/features/workspace-ai/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export const POST = handleBoundedResponsesWebhook
