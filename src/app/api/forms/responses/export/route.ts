import { handleFormResponseExport, handleFormResponseSheetCopy } from "@/features/organization-forms/server"
export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const GET = handleFormResponseExport
export const POST = handleFormResponseSheetCopy
