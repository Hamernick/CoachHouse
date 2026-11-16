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

## Managed-agent consumer interface

Use the existing `@/features/google-mail/server` facade; no separate connector
adapter is required. Bind `actorId`/`orgId` from authenticated application context,
never model arguments. P02 owns tool registration and managed-session disclosure.

| Export | Qualified domain behavior / consumer obligation |
| --- | --- |
| `getMailIdentity(actor)` | Current provider scope/account check; credential-free identity. Bind retained evidence to actor, organization, subject, email and connection revision. |
| `searchMail(actor, query, pageToken?, signal?)`, `readMail(actor, id, signal?)` | Current-authorized retrieval with final identity checks. Results are actor-private and untrusted. Raw MIME, attachments and search metadata are not a model payload; reuse the existing bounded private research projection and current-source revalidation. |
| `saveMailDraft(actor, id, input, revision?)`, `mailDraftSchema` | Normalize and save an actor-private **local** connector draft; update requires the observed revision. Retain the same ID to recover an uncertain create. Requires a connected mailbox; never creates a Gmail provider draft, approves or sends. |
| `reopenMail(actor, id)` | Authorized reopening of the private saved record, including receipt state. Recheck current authority on every reopen; do not copy its body, attachments, recipients or metadata into shared outputs. |

Ordinary email composition/refinement in chat must not call these connector
operations or require Gmail. Only an explicit mailbox-context or connector-save
request crosses this interface. `approveMail`, `sendMail` and recovery dispatch
are not model tools; manual reviewed routes retain effect authority. Changes to
recipients, content or attachments invalidate approval, including edit-and-revert.
A saved draft is not provider acceptance; `accepted` is not Sent confirmation or
recipient delivery. Uncertain outcomes use existing read-only reconciliation,
never another dispatch. Access loss withholds the response even if a local write
or provider receipt was committed; it does not undo that effect.

The existing private-research adapter is controlled-test evidence only. Managed
Gmail session binding, permitted processing and real provider behavior remain
separately qualified through P10/P02; Gmail is excluded from synthetic M1a.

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

### November13 continuation checkpoint

P10 transferred the existing 41-file allocation after the prior writer stopped.
Local merge `d15f2366` consumes `cf599d2d`, including `184a91b6` action narrowing
and `65207a40` private AI reads. Its tree exactly matches that integrated baseline;
the original lane history and private `.tmp/p05/` receipts remain intact.

Change → recovery now checks current provider authority before reading any saved
state and rechecks connection identity before disclosure; refresh/revocation and
disconnect clear retrieved mail, query/pagination and account display. Returning
to the same account preserves the draft but requires renewed review; switching
mailbox/workspace clears the previous context even when no draft was opened.
Affected evidence → service recovery denial/races and controller refresh/private
display paths. Required checks → focused MIME/service/provider/routes, controlled
browser refresh/scope/reapproval and existing stale-edit recovery, lint/types,
then one local Graphify refresh. SQL, OAuth transport and shared AI definitions
are unchanged; their prior qualified evidence is reused, with its limitations.

Progress: 128 focused cases passed in 2.80s; changed-file ESLint passed. Four
affected controlled browser journeys passed in 13.8s; localhost3193 and its
browser are stopped. Types and graph are queued through P10 to avoid overlapping
other live checks. Recover from this checkpoint,
`.tmp/p05/continuation-focused.log` and `continuation-browser-report.json`.
No actual Gmail evidence or messages are used. Shared AI draft preparation awaits P10's stable contract/allocation; real
provider qualification and hosted/release gates remain separate.

### November14 managed-agent continuation checkpoint

P10 confirmed predecessor release and this successor's existing `08042a20` lane.
This slice owns only this README, `server/service.ts` and
`tests/acceptance/google-mail.test.ts`; package/lock belong to P02 and shared
environment/AI files are outside the allocation.

Change → recheck current identity/access after draft create/edit, approval,
send replay, accepted settlement and Sent recovery settlement, before returning
private records. Keep disclosure errors outside send-uncertainty handling so
existing client access-loss handling hides mailbox content. Persisted effects
remain accepted/sent and cannot dispatch again. Document the unchanged facade
for P02, with mailbox-free chat composition kept separate from connector saving.

Affected evidence → 18 late account-replacement/disconnect/membership-denial
cases failed before the fix. The service/route group passes 100 cases (2.61s);
the existing private research consumer passes 15 (9.62s). A test fixture's
disconnected state was corrected to the declared `reconnect_required` enum;
its six affected cases pass (1.15s). Scoped ESLint and diff checks pass.

Required checks → P10 explicitly queues affected integrated types after the SDK
settles and owns the scheduled graph refresh; neither is claimed passed here.
Unchanged SQL, provider/OAuth and browser evidence is reused by source/dependency
hash, retaining its disposable/mock limitations. No actual mailbox, database,
OAuth, paid, remote Git or deployment action occurred. Managed Gmail binding and
live/provider/release qualification remain open; synthetic M1a excludes Gmail.

Recovery → `.tmp/p05/managed-disclosure-verification.json` and matching
`managed-disclosure-*.log`; original private receipts are untouched. P10 owns
integration and shared checkpoint/log updates. Reused unchanged evidence avoided
unnecessary SQL/browser reruns; the timings above are check durations, not a
measured speedup.

### November15 send-denial continuation checkpoint

P10 allocated this README, `server/service.ts`,
`tests/acceptance/google-mail.test.ts` and `tests/browser/google-mail/mail.spec.ts`.
All four source blobs matched integration `675f8f39` before edits; the existing
lane/private receipts remain intact.

Change → preserve known authority-denial errors from the postclaim identity
check and accepted/unknown receipt persistence. Existing client handling then
hides retrieved mail, draft and history. A denied settlement leaves the durable
claim locked; generic transport/storage failures still report `send_unknown`.
Restored access and absent Sent evidence never permit another dispatch.

Affected evidence → nine new service cases fail before the fix; 109 service/route
cases pass (1.59s), and scoped ESLint/diff checks pass. Eighteen unchanged dependency
hashes match the prior receipt, retaining SQL/OAuth/provider/private-chat proof
and unaffected browser evidence with their original limitations.

Required checks → P10 released the browser slot after P01/P02 live work closed.
The one controlled send-denial browser case passes (8.5s total, 5.3s case), proving
private UI removal and locked receipt recovery without another send. Its fixture
server PID/cwd was verified; localhost3193 is stopped with no listener. Integrated
affected types and graph remain P10-coordinated. Controlled evidence does not
establish live provider acceptance or delivery. No provider/SQL/OAuth/shared-AI
changes or real sends.

Recovery → `.tmp/p05/send-denial-verification.json`, matching logs/browser report
and `send-denial.playwright.config.ts`;
original `.tmp/p05/managed-disclosure-verification.json` is untouched. P10 owns
shared logs and integration. Focused service duration is measured; no speedup
claim. Resource waiting is separate from check execution.

Source references: [send](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send),
[draft lifecycle](https://developers.google.com/workspace/gmail/api/guides/drafts),
[threads](https://developers.google.com/workspace/gmail/api/guides/threads),
[send uncertainty](https://developers.google.com/workspace/gmail/api/guides/handle-errors).
Gmail documents no send idempotency key or atomic draft compare-and-send.
