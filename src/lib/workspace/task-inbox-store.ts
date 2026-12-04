export type InboxKind = "task" | "review" | "meeting" | "question"
export type InboxAction = {
  id: string
  kind: InboxKind
  title: string
  startedAt?: number
  completedAt: number | null
  answer?: string
  fileId?: string
}
export type InboxDocument = Pick<File, "name" | "type" | "size"> & { id: string }
export type InboxItem = {
  id: string
  title: string
  createdAt: number
  description?: string
  startsAt?: number
  dueAt?: number
  assigneeIds?: string[]
  completedAt: number | null
  startedAt?: number
  actions: InboxAction[]
  documents?: InboxDocument[]
}
export type InboxTaskDetails = Pick<InboxItem, "title" | "description" | "startsAt" | "dueAt" | "assigneeIds">
export type InboxEntry = { kind: InboxKind; title: string; file?: File }
type LegacyItem = Omit<InboxItem, "actions"> & { kind: InboxKind; answer?: string }

function asTask(record: InboxItem | LegacyItem): InboxItem {
  if ("actions" in record) return record
  const { kind, answer, ...task } = record
  return { ...task, actions: kind === "task" ? [] : [{
    id: task.id, kind, title: task.title, completedAt: task.completedAt, answer,
    fileId: kind === "review" ? task.id : undefined,
  }] }
}

async function openInbox(scope: string) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("coach-house:task-inbox:" + scope, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore("items", { keyPath: "id" })
      request.result.createObjectStore("files")
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
}

async function transaction<T>(scope: string, mode: IDBTransactionMode, run: (tx: IDBTransaction) => IDBRequest<T>) {
  const db = await openInbox(scope)
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(["items", "files"], mode)
      const request = run(tx)
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error ?? new Error("Task storage unavailable"))
    })
  } finally {
    db.close()
  }
}

export async function listInbox(scope: string): Promise<InboxItem[]> {
  const records: (InboxItem | LegacyItem)[] = await transaction(scope, "readonly", tx => tx.objectStore("items").getAll())
  return records.map(asTask).sort((a, b) => b.createdAt - a.createdAt || a.title.localeCompare(b.title))
}

export function readInboxFile(scope: string, id: string): Promise<File | undefined> {
  return transaction(scope, "readonly", tx => tx.objectStore("files").get(id))
}

function makeAction(tx: IDBTransaction, entry: InboxEntry): InboxAction {
  const id = crypto.randomUUID()
  if (entry.file) tx.objectStore("files").add(entry.file, id)
  return { id, kind: entry.kind, title: entry.title, fileId: entry.file ? id : undefined, completedAt: null }
}

function saveDocuments(tx: IDBTransaction, files: File[]): InboxDocument[] {
  return files.map(file => {
    const id = crypto.randomUUID()
    tx.objectStore("files").add(file, id)
    return { id, name: file.name, type: file.type, size: file.size }
  })
}

export function addInboxItems(scope: string, entries: InboxEntry[]) {
  return transaction(scope, "readwrite", tx => {
    const groups = entries.length > 0 && entries.every(entry => entry.file) ? [entries] : entries.map(entry => [entry])
    let firstId = ""
    for (const group of groups) {
      const id = crypto.randomUUID()
      firstId ||= id
      const first = group[0]
      const task: InboxItem = { id, title: group.length === 1 ? first.title : first.title + " +" + (group.length - 1),
        completedAt: null, createdAt: Date.now(), actions: group.filter(entry => entry.kind !== "task").map(entry => makeAction(tx, entry)) }
      tx.objectStore("items").add(task)
    }
    return tx.objectStore("items").get(firstId)
  })
}

export function createInboxTask(scope: string, details: InboxTaskDetails, entries: InboxEntry[], files: File[] = []) {
  const id = crypto.randomUUID()
  return transaction(scope, "readwrite", tx => {
    const task: InboxItem = { ...details, id, createdAt: Date.now(), completedAt: null, actions: entries.map(entry => makeAction(tx, entry)) }
    if (files.length) task.documents = saveDocuments(tx, files)
    tx.objectStore("items").add(task)
    return tx.objectStore("items").get(id)
  })
}

function updateTask(scope: string, id: string, edit: (task: InboxItem, tx: IDBTransaction) => void) {
  return transaction(scope, "readwrite", tx => {
    const store = tx.objectStore("items")
    const read = store.get(id)
    read.onsuccess = () => {
      if (!read.result) { tx.abort(); return }
      const task = asTask(read.result)
      edit(task, tx)
      store.put(task)
    }
    return read
  })
}

export function appendInboxActions(scope: string, id: string, entries: InboxEntry[], files: File[] = []) {
  return updateTask(scope, id, (task, tx) => {
    if (entries.length) {
      task.actions.push(...entries.map(entry => makeAction(tx, entry)))
      task.completedAt = null
    }
    if (files.length) task.documents = [...(task.documents ?? []), ...saveDocuments(tx, files)]
  })
}

export function startInboxAction(scope: string, id: string, actionId: string | null) {
  return updateTask(scope, id, task => {
    if (actionId === null) task.startedAt ??= Date.now()
    else {
      const action = task.actions.find(entry => entry.id === actionId)
      if (action && !action.completedAt) action.startedAt ??= Date.now()
    }
  })
}

export function setInboxResponse(scope: string, id: string, actionId: string | null, answer: string | null) {
  return updateTask(scope, id, task => {
    const now = Date.now()
    if (actionId === null) {
      if (!task.actions.length) {
        task.startedAt ??= now
        task.completedAt = answer === null ? null : (task.completedAt ?? now)
      }
      return
    }
    const action = task.actions.find(entry => entry.id === actionId)
    if (!action) return
    action.startedAt ??= now
    action.completedAt = answer === null ? null : (action.completedAt ?? now)
    action.answer = answer ?? undefined
    task.completedAt = task.actions.every(entry => entry.completedAt !== null) ? (task.completedAt ?? now) : null
  })
}

export function inboxDropEntries(files: File[], text: string): { kind: InboxKind; title: string; file?: File }[] {
  if (files.length) return files.map(file => ({ kind: /\.ics$/i.test(file.name) || file.type === "text/calendar" ? "meeting" : "review", title: file.name, file }))
  return text.split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
    .filter(Boolean)
    .map(title => ({ kind: "task", title }))
}
