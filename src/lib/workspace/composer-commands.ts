type ComposerCommand = { id: string; label: string; description?: string }

export const objectiveCommand = "/objective"
export const objectiveTitleLimit = 240

export function readObjectiveCommand(text: string) {
  const match = /^\/objective(?:\s+([\s\S]*))?$/i.exec(text)
  return match ? (match[1] ?? "").trim() : null
}

export type ComposerCommands = {
  onSearch: (query: string) => Promise<ComposerCommand[]>
  onSelect: (command: ComposerCommand) => Promise<void>
}
