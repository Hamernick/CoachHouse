// The native PostgreSQL writer limits its JSON command to one megabyte.
// Indented JSON also accounts for PostgreSQL's JSONB key/value spacing.
export function withinDataViewSizeLimit(command: unknown) {
  return new TextEncoder().encode(JSON.stringify(command, null, 1)).byteLength <= 1_000_000
}
