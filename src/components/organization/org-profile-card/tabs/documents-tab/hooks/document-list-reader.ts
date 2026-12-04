export class DocumentLibraryReadError extends Error {
  constructor(readonly status: number) { super("Documents unavailable.") }
}

type Snapshot = { tag: string; data: unknown }
export type DocumentListSnapshots = Map<string, Snapshot>

/** Each URL includes the expected actor, organization and any workspace filter.
 * An old snapshot is readable only after this request independently authorizes it. */
export function documentListReader(previous: DocumentListSnapshots, signal: AbortSignal) {
  const snapshots: DocumentListSnapshots = new Map()
  async function read<T>(url: string, parse: (body: unknown) => T): Promise<T> {
    const cached = previous.get(url)
    const response = await fetch(url, {
      cache: "no-store", signal, headers: cached ? { "If-None-Match": cached.tag } : undefined,
    })
    if (cached && response.status === 304 && response.headers.get("etag") === cached.tag) {
      snapshots.set(url, cached)
      return cached.data as T
    }
    if (!response.ok) throw new DocumentLibraryReadError(response.status)
    const data = parse(await response.json())
    const tag = response.headers.get("etag")
    if (tag) snapshots.set(url, { data, tag })
    return data
  }
  return { read, snapshots }
}
export type DocumentListReader = ReturnType<typeof documentListReader>["read"]
