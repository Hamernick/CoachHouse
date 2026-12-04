import { NextResponse, type NextRequest } from "next/server"
import {
  detachGoogleDriveDocument,
  downloadForDriveViewer, GoogleDriveError,
  requireGoogleDriveContext,
} from "@/features/google-drive"
import {
  googleDriveFailure,
  googleDriveJson,
  googleDriveRequestId,
} from "../../route-support"

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ documentId: string }> }
) {
  const requestId = googleDriveRequestId()
  try {
    const { user, organization } = await requireGoogleDriveContext(
      request,
      new NextResponse(),
      true
    )
    const { documentId } = await params
    await detachGoogleDriveDocument(documentId, organization.orgId, user.id)
    return googleDriveJson({ ok: true }, 200, requestId, "documents_detach")
  } catch (error) {
    return googleDriveFailure(error, requestId, "documents_detach")
  }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ documentId: string }> }) {
  const requestId = googleDriveRequestId()
  try {
    const context = await requireGoogleDriveContext(request, new NextResponse())
    const { documentId } = await params
    const readBinding = async () => {
      const { data, error } = await context.supabase.from("organization_external_documents").select("provider_file_id")
        .eq("org_id", context.organization.orgId).eq("id", documentId).eq("provider", "google_drive").eq("status", "available").maybeSingle()
      if (error || !data) throw new GoogleDriveError("file_not_authorized", 403)
      return data.provider_file_id
    }
    const file = await readBinding()
    const download = await downloadForDriveViewer(context.user.id, file, request.signal)
    try {
      await context.recheck()
      if (await readBinding() !== file) throw new GoogleDriveError("file_not_authorized", 403)
      return download
    } catch (error) { await download.body?.cancel(); throw error }
  } catch (error) { return googleDriveFailure(error, requestId, "document_download") }
}
