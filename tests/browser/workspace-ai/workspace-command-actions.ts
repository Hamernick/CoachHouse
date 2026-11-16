export async function saveWorkspaceCommand(command: unknown) {
  if (!new URLSearchParams(location.search).has("sidebar-stability")) return { error: "Workspace commands are not part of this fixture." }
  const response = await fetch("/__fixture/workspace-command", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(command),
  })
  return response.json()
}
