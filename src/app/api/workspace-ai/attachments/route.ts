import { downloadPrivateChatCsvSummary, uploadPrivateChatAttachment } from "@/features/workspace-ai/server"

export const runtime = "nodejs"
export const POST = uploadPrivateChatAttachment

export const GET = downloadPrivateChatCsvSummary
