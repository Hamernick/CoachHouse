import {
  downloadGoogleDriveDocument,
  downloadGoogleDriveDocumentContent,
  downloadGoogleDriveThumbnail,
  openDriveDownload,
} from "./file-content"
import "server-only"
import { downloadGoogleDriveKnowledgeText } from "./knowledge-reader"

import { createHash, randomBytes } from "node:crypto"
import type { SupabaseClient } from "@supabase/supabase-js"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import type { Database } from "@/lib/supabase"
import {
  canReuseGoogleDriveRefreshToken,
  normalizeGoogleDriveFileIds,
  normalizeGoogleDriveOAuthCallbackInput,
  normalizeGoogleDriveReturnPath,
} from "../lib"
import type {
  GoogleDriveConnectionSummary,
  GoogleDriveDocument,
} from "../types"
import { GoogleDriveError } from "../types"
import {
  getGoogleDriveConfig,
  getGoogleDrivePickerConfig,
  GOOGLE_DRIVE_SCOPES,
  GOOGLE_DRIVE_SCOPE,
} from "./config"
import {
  exchangeGoogleDriveCode,
  getGoogleDriveFile,
  refreshGoogleDriveAccessToken,
  revokeGoogleDriveToken,
} from "./google-api"
import {
  decryptGoogleDriveSecret,
  encryptGoogleDriveSecret,
} from "./token-crypto"

type AdminClient = SupabaseClient<Database>
type ConnectionRow =
  Database["public"]["Tables"]["google_drive_connections"]["Row"]

const INTENT_TTL_MS = 10 * 60 * 1000

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

function base64Url(bytes: number) {
  return randomBytes(bytes).toString("base64url")
}

function intentAad(userId: string, orgId: string) {
  return `google-drive:oauth-intent:${userId}:${orgId}`
}

function connectionAad(userId: string) {
  return `google-drive:connection:${userId}`
}

export async function startGoogleDriveConnection(input: {
  userId: string
  orgId: string
  returnPath?: unknown
}) {
  const config = getGoogleDriveConfig()
  const state = base64Url(32)
  const verifier = base64Url(64)
  const challenge = createHash("sha256").update(verifier).digest("base64url")
  const encrypted = encryptGoogleDriveSecret(
    verifier,
    intentAad(input.userId, input.orgId)
  )
  const returnPath = normalizeGoogleDriveReturnPath(input.returnPath)
  const admin = createSupabaseAdminClient()
  const { error: cleanupError } = await admin
    .from("google_drive_oauth_intents")
    .delete()
    .eq("user_id", input.userId)
  if (cleanupError) throw new GoogleDriveError("provider_unavailable", 503)
  const { error } = await admin.from("google_drive_oauth_intents").insert({
    user_id: input.userId,
    org_id: input.orgId,
    state_sha256: sha256(state),
    pkce_verifier_ciphertext: encrypted.ciphertext,
    pkce_verifier_iv: encrypted.iv,
    pkce_verifier_auth_tag: encrypted.authTag,
    key_version: encrypted.keyVersion,
    return_path: returnPath,
    expires_at: new Date(Date.now() + INTENT_TTL_MS).toISOString(),
  })
  if (error) throw new GoogleDriveError("provider_unavailable", 503)

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth")
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: GOOGLE_DRIVE_SCOPES.join(" "),
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent select_account",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString()
  return url.toString()
}

export async function completeGoogleDriveConnection(input: {
  userId: string
  orgId: string
  state: string
  code: string
}) {
  const callbackInput = normalizeGoogleDriveOAuthCallbackInput(
    input.state,
    input.code
  )
  if (!callbackInput) throw new GoogleDriveError("invalid_state", 400)

  const admin = createSupabaseAdminClient()
  const { data: intent, error: intentError } = await admin
    .from("google_drive_oauth_intents")
    .select("*")
    .eq("state_sha256", sha256(callbackInput.state))
    .eq("user_id", input.userId)
    .eq("org_id", input.orgId)
    .is("consumed_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle()
  if (intentError) throw new GoogleDriveError("provider_unavailable", 503)
  if (!intent) throw new GoogleDriveError("invalid_state", 400)

  const now = new Date().toISOString()
  const { data: consumed, error: consumeError } = await admin
    .from("google_drive_oauth_intents")
    .update({ consumed_at: now })
    .eq("id", intent.id)
    .is("consumed_at", null)
    .select("id")
    .maybeSingle()
  if (consumeError) throw new GoogleDriveError("provider_unavailable", 503)
  if (!consumed) throw new GoogleDriveError("invalid_state", 400)

  const verifier = decryptGoogleDriveSecret(
    {
      ciphertext: intent.pkce_verifier_ciphertext,
      iv: intent.pkce_verifier_iv,
      authTag: intent.pkce_verifier_auth_tag,
      keyVersion: intent.key_version,
    },
    intentAad(input.userId, input.orgId)
  )
  const { error: intentDeleteError } = await admin
    .from("google_drive_oauth_intents")
    .delete()
    .eq("id", intent.id)
  if (intentDeleteError) throw new GoogleDriveError("provider_unavailable", 503)
  const result = await exchangeGoogleDriveCode(callbackInput.code, verifier)
  const { data: existing, error: existingError } = await admin
    .from("google_drive_connections")
    .select("*")
    .eq("user_id", input.userId)
    .maybeSingle()
  if (existingError) throw new GoogleDriveError("provider_unavailable", 503)

  let refreshToken = result.tokens.refresh_token
  if (
    !refreshToken &&
    existing &&
    canReuseGoogleDriveRefreshToken(existing.google_subject, result.subject) &&
    existing.refresh_token_ciphertext &&
    existing.refresh_token_iv &&
    existing.refresh_token_auth_tag &&
    existing.key_version
  ) {
    refreshToken = decryptGoogleDriveSecret(
      {
        ciphertext: existing.refresh_token_ciphertext,
        iv: existing.refresh_token_iv,
        authTag: existing.refresh_token_auth_tag,
        keyVersion: existing.key_version,
      },
      connectionAad(input.userId)
    )
  }
  if (!refreshToken) throw new GoogleDriveError("missing_refresh_token", 409)
  const encrypted = encryptGoogleDriveSecret(
    refreshToken,
    connectionAad(input.userId)
  )
  const { error } = await admin.from("google_drive_connections").upsert(
    {
      user_id: input.userId,
      google_subject: result.subject,
      google_email: result.email,
      refresh_token_ciphertext: encrypted.ciphertext,
      refresh_token_iv: encrypted.iv,
      refresh_token_auth_tag: encrypted.authTag,
      key_version: encrypted.keyVersion,
      granted_scopes: result.scopes,
      status: "connected",
      last_verified_at: now,
      last_error_code: null,
      connected_at: now,
      disconnected_at: null,
    },
    { onConflict: "user_id" }
  )
  if (error) throw new GoogleDriveError("provider_unavailable", 503)
  return intent.return_path
}

async function getConnection(
  admin: AdminClient,
  userId: string,
  signal?: AbortSignal,
): Promise<ConnectionRow> {
  signal?.throwIfAborted()
  const { data, error } = await admin
    .from("google_drive_connections")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "connected")
    .maybeSingle()
  signal?.throwIfAborted()
  if (error) throw new GoogleDriveError("provider_unavailable", 503)
  if (!data) throw new GoogleDriveError("google_revoked", 409)
  return data
}

async function getAccessToken(admin: AdminClient, userId: string, signal?: AbortSignal) {
  const connection = await getConnection(admin, userId, signal)
  if (signal && !connection.granted_scopes.includes(GOOGLE_DRIVE_SCOPE)) throw new GoogleDriveError("scope_denied", 403)
  if (
    !connection.refresh_token_ciphertext ||
    !connection.refresh_token_iv ||
    !connection.refresh_token_auth_tag ||
    !connection.key_version
  ) {
    throw new GoogleDriveError("google_revoked", 409)
  }
  const refreshToken = decryptGoogleDriveSecret(
    {
      ciphertext: connection.refresh_token_ciphertext,
      iv: connection.refresh_token_iv,
      authTag: connection.refresh_token_auth_tag,
      keyVersion: connection.key_version,
    },
    connectionAad(userId)
  )
  try {
    signal?.throwIfAborted()
    const accessToken = signal ? await refreshGoogleDriveAccessToken(refreshToken, signal) : await refreshGoogleDriveAccessToken(refreshToken)
    signal?.throwIfAborted()
    await admin
      .from("google_drive_connections")
      .update({
        last_verified_at: new Date().toISOString(),
        last_error_code: null,
      })
      .eq("id", connection.id)
    signal?.throwIfAborted()
    return { accessToken, connection }
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof GoogleDriveError && error.code === "google_revoked") {
      await clearDriveConnection(admin, connection.id, "revoked", connection)
    }
    throw error
  }
}

export async function getGoogleDriveConnection(
  userId: string
): Promise<GoogleDriveConnectionSummary> {
  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from("google_drive_connections")
    .select("google_email,status")
    .eq("user_id", userId)
    .maybeSingle()
  if (error) throw new GoogleDriveError("provider_unavailable", 503)
  if (!data)
    return { connected: false, googleEmail: null, status: "not_connected" }
  return {
    connected: data.status === "connected",
    googleEmail: data.status === "connected" ? data.google_email : null,
    status: data.status as GoogleDriveConnectionSummary["status"],
  }
}

export async function createGoogleDrivePickerToken(userId: string) {
  const pickerConfig = getGoogleDrivePickerConfig()
  const signal = AbortSignal.timeout(30_000)
  const admin = createSupabaseAdminClient({ actorId: userId, requestTimeoutMs: 10_000 })
  const { accessToken, connection } = await getAccessToken(admin, userId, signal)
  await assertCurrentDriveConnection(admin, userId, connection, signal)
  return { accessToken, ...pickerConfig }
}

export async function attachGoogleDriveDocuments(input: {
  userId: string
  orgId: string
  fileIds: unknown
}) {
  const fileIds = normalizeGoogleDriveFileIds(input.fileIds)
  if (!fileIds) throw new GoogleDriveError("invalid", 400)
  const admin = createSupabaseAdminClient({ actorId: input.userId })
  const { accessToken, connection } = await getAccessToken(admin, input.userId)
  const files = await Promise.all(
    fileIds.map((id) => getGoogleDriveFile(accessToken, id))
  )
  const now = new Date().toISOString()
  const { data, error } = await admin.from("organization_external_documents").upsert(
    files.map((file) => ({
      org_id: input.orgId,
      provider: "google_drive",
      provider_file_id: file.id,
      connection_id: connection.id,
      name: file.name,
      mime_type: file.mimeType,
      web_view_link: file.webViewLink,
      drive_id: file.driveId,
      modified_at: file.modifiedAt,
      status: file.status,
      attached_by: input.userId,
      last_verified_at: now,
    })),
    { onConflict: "org_id,provider,provider_file_id" }
  ).select("id")
  if (error || !data) throw new GoogleDriveError("provider_unavailable", 503)
  return data.map(row => row.id)
}

export async function listGoogleDriveDocuments(
  supabase: SupabaseClient<Database>,
  orgId: string
): Promise<GoogleDriveDocument[]> {
  const { data, error } = await supabase
    .from("organization_external_documents")
    .select("id,name,mime_type,web_view_link,modified_at,status")
    .eq("org_id", orgId)
    .eq("provider", "google_drive")
    .order("name", { ascending: true })
  if (error) throw new GoogleDriveError("provider_unavailable", 503)
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    mimeType: row.mime_type,
    webViewLink: row.web_view_link,
    modifiedAt: row.modified_at,
    status: row.status as GoogleDriveDocument["status"],
  }))
}

export async function getGoogleDriveDocumentThumbnail(input: {
  documentId: string
  orgId: string
  actorId: string
}) {
  if (!/^[0-9a-f-]{36}$/i.test(input.documentId))
    throw new GoogleDriveError("invalid", 400)
  const admin = createSupabaseAdminClient({ actorId: input.actorId, requestTimeoutMs: 10000 })
  const readAttachment = () => admin
    .from("organization_external_documents")
    .select("provider_file_id,connection_id,status")
    .eq("id", input.documentId)
    .eq("org_id", input.orgId)
    .eq("provider", "google_drive")
    .abortSignal(AbortSignal.timeout(10000)).maybeSingle()
  const { data: document, error: documentError } = await readAttachment()
  if (documentError) throw new GoogleDriveError("provider_unavailable", 503)
  if (!document || document.status !== "available" || !document.connection_id) {
    throw new GoogleDriveError("file_not_authorized", 403)
  }
  const connectionId = document.connection_id
  const readOwner = () => admin
    .from("google_drive_connections")
    .select("id,user_id,status")
    .eq("id", connectionId)
    .abortSignal(AbortSignal.timeout(10000)).maybeSingle()
  const { data: ownerConnection, error: connectionError } = await readOwner()
  if (connectionError) throw new GoogleDriveError("provider_unavailable", 503)
  if (!ownerConnection || ownerConnection.status !== "connected")
    throw new GoogleDriveError("google_revoked", 409)
  const { accessToken, connection } = await getAccessToken(
    admin,
    ownerConnection.user_id
  )
  if (connection.id !== document.connection_id)
    throw new GoogleDriveError("file_not_authorized", 403)
  const thumbnail = await downloadGoogleDriveThumbnail(accessToken, document.provider_file_id)
  const [current, owner] = await Promise.all([readAttachment(), readOwner()])
  if (current.error || owner.error) throw new GoogleDriveError("provider_unavailable", 503)
  if (!current.data || current.data.status !== "available"
    || current.data.provider_file_id !== document.provider_file_id
    || current.data.connection_id !== document.connection_id
    || !owner.data || owner.data.status !== "connected" || owner.data.user_id !== ownerConnection.user_id)
    throw new GoogleDriveError("file_not_authorized", 403)
  return thumbnail
}

export async function detachGoogleDriveDocument(
  documentId: string,
  orgId: string,
  actorId: string
) {
  if (!/^[0-9a-f-]{36}$/i.test(documentId))
    throw new GoogleDriveError("invalid", 400)
  const { error, count } = await createSupabaseAdminClient({ actorId })
    .from("organization_external_documents")
    .delete({ count: "exact" })
    .eq("id", documentId)
    .eq("org_id", orgId)
  if (error || count !== 1) throw new GoogleDriveError("invalid", 404)
}

export async function disconnectGoogleDrive(input: {
  admin?: AdminClient
  userId: string
  status?: "disconnected" | "revoked"
  revoke?: boolean
}) {
  const admin = input.admin ?? createSupabaseAdminClient()
  const { data: connection, error: connectionError } = await admin
    .from("google_drive_connections")
    .select("*")
    .eq("user_id", input.userId)
    .maybeSingle()
  if (connectionError) throw new GoogleDriveError("provider_unavailable", 503)
  if (!connection) return
  // Ordinary disconnects are local: revocation also affects Calendar/login.
  // Account deletion explicitly requests best-effort revocation before erasure.
  if (
    input.revoke === true &&
    connection.refresh_token_ciphertext &&
    connection.refresh_token_iv &&
    connection.refresh_token_auth_tag &&
    connection.key_version
  ) {
    try {
      const token = decryptGoogleDriveSecret(
        {
          ciphertext: connection.refresh_token_ciphertext,
          iv: connection.refresh_token_iv,
          authTag: connection.refresh_token_auth_tag,
          keyVersion: connection.key_version,
        },
        connectionAad(input.userId)
      )
      await revokeGoogleDriveToken(token)
    } catch {
      // Unreadable tokens or provider outages must not prevent local erasure.
    }
  }
  await clearDriveConnection(admin, connection.id, input.status ?? "disconnected")
}

async function clearDriveConnection(admin: AdminClient, id: string, status: "disconnected" | "revoked", failedGrant?: ConnectionRow) {
  let update = admin
    .from("google_drive_connections")
    .update({
      refresh_token_ciphertext: null,
      refresh_token_iv: null,
      refresh_token_auth_tag: null,
      key_version: null,
      status,
      disconnected_at: new Date().toISOString(),
    })
    .eq("id", id)
  // Reconnecting updates the same row. A late failure belongs only to the grant that was refreshed.
  if (failedGrant) update = update.eq("google_subject", failedGrant.google_subject)
    .eq("connected_at", failedGrant.connected_at).eq("status", "connected")
  const { error } = await update
  if (error) throw new GoogleDriveError("provider_unavailable", 503)
}

export async function importGoogleDriveFile(input: {
  userId: string
  fileId: unknown
}) {
  const ids = normalizeGoogleDriveFileIds([input.fileId])
  if (!ids) throw new GoogleDriveError("invalid", 400)
  const { accessToken } = await getAccessToken(
    createSupabaseAdminClient(),
    input.userId
  )
  return downloadGoogleDriveDocument(accessToken, ids[0])
}

export async function getSelectedGoogleDriveFile(
  userId: string,
  fileId: unknown
) {
  const ids = normalizeGoogleDriveFileIds([fileId])
  if (!ids) throw new GoogleDriveError("invalid", 400)
  const { accessToken } = await getAccessToken(
    createSupabaseAdminClient(),
    userId
  )
  const file = await getGoogleDriveFile(accessToken, ids[0])
  if (file.status !== "available")
    throw new GoogleDriveError("file_not_authorized", 403)
  return file
}

export async function getGoogleDriveFileContent(input: {
  userId: string
  fileId: unknown
}) {
  const ids = normalizeGoogleDriveFileIds([input.fileId])
  if (!ids) throw new GoogleDriveError("invalid", 400)
  const { accessToken } = await getAccessToken(
    createSupabaseAdminClient(),
    input.userId
  )
  return downloadGoogleDriveDocumentContent(accessToken, ids[0])
}

/** Selected grounding reads use only the acting user's current Google identity. */
export async function readGoogleDriveKnowledgeDocument(input: { userId: string; fileId: unknown; signal?: AbortSignal }) {
  input.signal?.throwIfAborted()
  const ids = normalizeGoogleDriveFileIds([input.fileId])
  if (!ids) throw new GoogleDriveError("invalid", 400)
  const signal = input.signal ? AbortSignal.any([input.signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000)
  const admin = createSupabaseAdminClient({ actorId: input.userId, requestTimeoutMs: 10_000 })
  const { accessToken, connection } = await getAccessToken(admin, input.userId, signal)
  const file = await getGoogleDriveFile(accessToken, ids[0], signal)
  signal.throwIfAborted()
  if (file.status !== "available" || !file.canDownload || !file.version || !file.modifiedAt)
    throw new GoogleDriveError("file_not_authorized", 403)
  const text = await downloadGoogleDriveKnowledgeText(accessToken, file, signal)
  signal.throwIfAborted()
  const currentFile = await getGoogleDriveFile(accessToken, ids[0], signal)
  signal.throwIfAborted()
  if (currentFile.status !== "available" || !currentFile.canDownload || currentFile.id !== file.id || currentFile.mimeType !== file.mimeType)
    throw new GoogleDriveError("file_not_authorized", 403)
  if (currentFile.version !== file.version || currentFile.modifiedAt !== file.modifiedAt
    || currentFile.name !== file.name || currentFile.webViewLink !== file.webViewLink)
    throw new GoogleDriveError("provider_unavailable", 503)
  await assertCurrentDriveConnection(admin, input.userId, connection, signal)
  return { ...text, fileId: file.id, name: file.name, mimeType: file.mimeType, webViewLink: file.webViewLink,
    providerVersion: file.version, modifiedAt: file.modifiedAt,
    executionIdentity: sha256(`google-drive-viewer:${connection.id}:${connection.google_subject}:${new Date(connection.connected_at).getTime()}`) }
}

async function assertCurrentDriveConnection(admin: AdminClient, userId: string, connection: ConnectionRow, signal: AbortSignal) {
  const current = await getConnection(admin, userId, signal)
  if (!current.granted_scopes.includes(GOOGLE_DRIVE_SCOPE)) throw new GoogleDriveError("scope_denied", 403)
  if (current.id !== connection.id || current.google_subject !== connection.google_subject || current.connected_at !== connection.connected_at
    || current.refresh_token_ciphertext !== connection.refresh_token_ciphertext)
    throw new GoogleDriveError("google_revoked", 409)
  signal.throwIfAborted()
}

// Interactive linked reads always use the current viewer's own connection.
export async function readGoogleSheetRange(userId: string, range: import("../sheets").GoogleSheetRange, typed = false, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const { readGoogleSheetGrid } = await import("./sheets-read")
  const { googleSheetRangeSchema } = await import("../sheets")
  range = googleSheetRangeSchema.parse(range)
  const admin = createSupabaseAdminClient()
  const { accessToken, connection } = await getAccessToken(admin, userId)
  const file = await getGoogleDriveFile(accessToken, range.spreadsheetId)
  if (file.status !== "available" || file.mimeType !== "application/vnd.google-apps.spreadsheet") throw new GoogleDriveError("file_not_authorized", 403)
  const grid = await readGoogleSheetGrid(accessToken, range, typed, signal)
  const recheckedFile = await getGoogleDriveFile(accessToken, range.spreadsheetId)
  if (recheckedFile.status !== "available" || recheckedFile.mimeType !== "application/vnd.google-apps.spreadsheet") throw new GoogleDriveError("file_not_authorized", 403)
  if (typed && (!file.version || file.version !== recheckedFile.version || file.modifiedAt !== recheckedFile.modifiedAt)) throw new GoogleDriveError("provider_unavailable", 503)
  signal?.throwIfAborted()
  const current = await getConnection(admin, userId)
  if (current.id !== connection.id || current.google_subject !== connection.google_subject || current.connected_at !== connection.connected_at || current.refresh_token_ciphertext !== connection.refresh_token_ciphertext) throw new GoogleDriveError("google_revoked", 409)
  return { ...grid, email: connection.google_email, ...(typed ? {providerVersion:file.version} : {}),
    // Stable across routine token rotation; explicit reconnect/account replacement changes it.
    executionIdentity: createHash("sha256").update(`google-sheet-viewer:${connection.id}:${connection.google_subject}:${new Date(connection.connected_at).getTime()}`).digest("hex") }
}

export async function downloadForDriveViewer(userId: string, fileId: string, signal: AbortSignal) {
  const ids = normalizeGoogleDriveFileIds([fileId])
  if (!ids) throw new GoogleDriveError("invalid", 400)
  const admin = createSupabaseAdminClient({ actorId: userId, requestTimeoutMs: 10_000 })
  const { accessToken, connection } = await getAccessToken(admin, userId, signal)
  const download = await openDriveDownload(accessToken, ids[0], signal)
  try {
    const current = await getConnection(admin, userId, signal)
    if (current.id !== connection.id || current.google_subject !== connection.google_subject ||
      current.connected_at !== connection.connected_at || !current.granted_scopes.includes(GOOGLE_DRIVE_SCOPE))
      throw new GoogleDriveError("google_revoked", 409)
    return download
  } catch (error) {
    await download.body?.cancel()
    throw error
  }
}

/** A reviewed copy uses the signed-in actor's existing drive.file grant. */
export async function openFormResponseSheetDestination(userId: string, fileId: string) {
  const ids = normalizeGoogleDriveFileIds([fileId])
  if (!ids || ids[0] !== fileId) throw new GoogleDriveError("invalid", 400)
  const signal = AbortSignal.timeout(30_000)
  const { accessToken, connection } = await getAccessToken(createSupabaseAdminClient({actorId:userId}), userId, signal)
  const file = await getGoogleDriveFile(accessToken, fileId, signal, true)
  if (file.status !== "available")
    throw new GoogleDriveError("file_not_authorized", 403)
  const { createSheetCopyTransport } = await import("./reviewed-sheet-copy")
  return { name:file.name, connectionId:connection.id, connectedAt:connection.connected_at,
    identity:createHash("sha256").update(JSON.stringify([connection.id,connection.google_subject,connection.connected_at])).digest("hex"),
    ...createSheetCopyTransport(accessToken, fileId, signal) }
}
