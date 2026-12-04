import { IDBFactory } from "fake-indexeddb"
import { afterEach, expect, it, vi } from "vitest"
import { appendInboxActions, listInbox, readInboxFile, setInboxResponse } from "../../src/lib/workspace/task-inbox-store"

afterEach(() => vi.unstubAllGlobals())

it("keeps an earlier reviewed file and receipt when a new action reopens its task", async () => {
  vi.stubGlobal("indexedDB", new IDBFactory())
  const open = indexedDB.open("coach-house:task-inbox:legacy", 1)
  open.onupgradeneeded = () => {
    open.result.createObjectStore("items", { keyPath: "id" })
    open.result.createObjectStore("files")
  }
  const db = await new Promise<IDBDatabase>(resolve => { open.onsuccess = () => resolve(open.result) })
  const tx = db.transaction(["items", "files"], "readwrite")
  tx.objectStore("items").put({ id: "minutes", kind: "review", title: "Minutes.txt", createdAt: 100, completedAt: 200, answer: "Reviewed" })
  tx.objectStore("files").put(new Blob(["Original minutes"]), "minutes")
  await new Promise<void>(resolve => { tx.oncomplete = () => resolve() })
  db.close()
  expect((await listInbox("legacy"))[0].completedAt).toBe(200)
  const attachment = new File(["Agenda"], "Agenda.txt", { type: "text/plain" })
  await appendInboxActions("legacy", "minutes", [], [attachment])
  const [withDocument] = await listInbox("legacy")
  expect(withDocument.completedAt).toBe(200)
  expect(withDocument.actions).toHaveLength(1)
  expect(withDocument.documents).toEqual([{ id: expect.any(String), name: "Agenda.txt", size: 6, type: "text/plain" }])
  expect(await (await readInboxFile("legacy", withDocument.documents![0].id))?.text()).toBe("Agenda")
  await appendInboxActions("legacy", "minutes", [{ kind: "question", title: "Approve?" }])
  const [task] = await listInbox("legacy")
  expect(task.completedAt).toBeNull()
  expect(task.actions[0]).toMatchObject({ id: "minutes", fileId: "minutes", answer: "Reviewed", completedAt: 200 })
  expect(task.documents).toEqual(withDocument.documents)
  expect(await (await readInboxFile("legacy", "minutes"))?.text()).toBe("Original minutes")
  await setInboxResponse("legacy", "minutes", task.actions[1].id, "Yes")
  expect((await listInbox("legacy"))[0].completedAt).toBeGreaterThan(200)
})
