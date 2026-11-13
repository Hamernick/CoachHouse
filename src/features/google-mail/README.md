# Gmail

P05 owns actor-private Gmail retrieval, local editable drafts, explicit review/send,
and reopenable provider receipts. Gmail remains disabled by default. No existing
Drive/Calendar tokens or scopes are reused, and no Gmail draft is overwritten.

## Runtime contract

- Tools → Gmail uses authenticated, same-origin `/api/integrations/google-mail/*`
  handlers. Actor and active organization come from the current session. Support
  access cannot read or act through another person's mailbox.
- OAuth follows the existing Google PKCE/AES-GCM patterns with connector-specific
  secrets. State is consumed once. A completion nonce fences disconnect, newer
  intents and delayed first-connection callbacks. Reconnection invalidates old
  send approvals; same-account historical receipts remain reopenable.
- Request `gmail.readonly` and `gmail.send`, plus OpenID identity. No mailbox modify
  or provider-draft write permission is requested.
- Retrieved messages retain complete RAW MIME. Mailparser supplies bounded text
  and attachment display; HTML is never directly rendered or externally fetched.
  Original messages and attachments are downloadable. Unsupported content fails
  explicitly instead of being truncated. Replies retain provider thread, original
  subject and RFC references; the original message remains unchanged.
- Local drafts preserve To/Cc/Bcc, subject, text, optional HTML, attachment bytes,
  filenames/MIME/CID and reply references. Supported recipients are plain ASCII
  email addresses; display-name syntax and SMTPUTF8 addresses are refused.
- Explicit approval binds current actor/org/provider account/connection revision,
  saved draft revision, stable Message-ID and SHA256 of the exact encoded MIME.
  Any explicit edit to an approved draft, including edit-and-revert, clears review.
- Send atomically claims that exact intent once, then performs one provider POST.
  No lease expiry, timeout, missing draft or search miss can authorize another
  dispatch. Interrupted sends remain dispatching/unknown and cannot be edited.
- Provider acceptance is distinct from confirmation in Sent. Recovery only reads;
  a unique matching account/thread/Message-ID/recipient/body/attachment result with
  SENT label can settle confirmation. No result establishes recipient delivery.
  Provider MIME transformations that cannot be matched stay unresolved.
- RLS denies direct table access, including service-role writes. The service-only
  RPC uses current organization/closure/membership locks and actor serialization.
  Draft revisions preserve competing edits. Disconnect is exact own-account
  cleanup and leaves private drafts/receipts intact.

## Bounds

50 search results/page; 100 messages and 8 MiB aggregate RAW/thread; 8 MiB RAW per
retrieved message. Parsing allows 100 MIME parts, 64 KiB headers per part, 1 MiB
text/HTML and 20 attachments. Draft composition permits 100 recipients, 20
attachments, 120-byte filenames and at most 8 MiB final base64url MIME. History
returns 25 metadata-only records/page; full content requires an explicit reopen.

## Configuration and persistence

Six optional server-only names: `GOOGLE_MAIL_ENABLED`, `GOOGLE_MAIL_CLIENT_ID`,
`GOOGLE_MAIL_CLIENT_SECRET`, `GOOGLE_MAIL_REDIRECT_URI`,
`GOOGLE_MAIL_TOKEN_ENCRYPTION_KEYS`, `GOOGLE_MAIL_TOKEN_ENCRYPTION_CURRENT_VERSION`.
The redirect path is `/api/integrations/google-mail/callback`. No environment
values, credentials or provider registrations are included in this change.

`20261113020000_google_mail.sql` is local migration source only. Apply requires
separate target authorization. Existing authenticated Next/Supabase integration,
real Gmail OAuth/send/reconciliation, hosted CI and release remain unqualified.
AI capability registration remains P10-coordinated; no model is allowed to approve
or send through a generated proposal. Tools is the implemented manual entry.

## Verification and recovery

- `tests/acceptance/google-mail-provider.test.ts`: bounded/cancellable transport,
  exact payload and unknown outcomes without retries.
- `google-mail.test.ts`: MIME round trips, exact review, stale/revoked access,
  one dispatch, lost-response recovery and metadata history.
- `google-mail-auth.test.ts`, `google-mail-routes.test.ts`: PKCE, scopes/audience,
  encryption, completion nonce, route identity/origin/schema/size boundaries.
- `tests/google-mail.sql`: disposable native PostgreSQL only; real independent
  sessions verify claim/edit/reconnect/revocation/OAuth races and receipt state.
  Minimal fixture tables cover production READ COMMITTED guards, not hosted Auth
  or the complete schema. Existing databases must never run this fixture.
- `tests/browser/google-mail/mail.spec.ts`: actual Tools/Gmail controls against
  explicitly controlled HTTP/state, not real-provider or database proof.

Private command outputs and recovery pointers are in `.tmp/p05/`. P10 owns test
manifest registration, integrated type/graph evidence, canonical PRD and logs.
Source references: [send](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send),
[draft lifecycle](https://developers.google.com/workspace/gmail/api/guides/drafts),
[threads](https://developers.google.com/workspace/gmail/api/guides/threads),
[send uncertainty](https://developers.google.com/workspace/gmail/api/guides/handle-errors).
Gmail documents no send idempotency key or atomic draft compare-and-send.
