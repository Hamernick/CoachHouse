export async function accessWorkspaceResearchDraft(id: string, target: unknown, input?: unknown) {
  return (await fetch("/fixture-draft", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ id, target, input }),
  })).json()
}
