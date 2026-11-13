import { mailHandler } from "@/features/google-mail/server"
import type { NextRequest } from "next/server"
export const runtime = "nodejs"
type Context = { params: Promise<{ operation: string }> }
export async function GET(request: NextRequest, context: Context) { return mailHandler(request, (await context.params).operation) }
export async function POST(request: NextRequest, context: Context) { return mailHandler(request, (await context.params).operation) }
