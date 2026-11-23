type ComposerCommand = { id: string; label: string; description?: string }

export type ComposerCommands = {
  onSearch: (query: string) => Promise<ComposerCommand[]>
  onSelect: (command: ComposerCommand) => Promise<void>
}
