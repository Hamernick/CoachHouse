export const SPREADSHEET_MAX_BYTES = 1_000_000
export const SPREADSHEET_ACCEPT = ".csv,.xlsx"

export function isSpreadsheetFileName(name: string) {
  return /\.(csv|xlsx)$/i.test(name)
}

export type WorkspaceSpreadsheetFile = {
  organizationId: string
  userId: string
  read: (signal: AbortSignal) => Promise<File>
}

export type RegisterWorkspaceSpreadsheetDrop = (
  element: HTMLElement,
  receive: (file: WorkspaceSpreadsheetFile) => Promise<boolean>
) => (() => void) | undefined
