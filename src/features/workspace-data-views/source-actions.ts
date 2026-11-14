"use server"
import { runDataViewCommand as runCommand } from "./server/actions"
import { exportNativeTableCsv as exportCsv } from "./server/table-export"
export async function runDataViewCommand(input: unknown) {
  return runCommand(input)
}
export async function exportNativeTableCsv(input: unknown) {
  return exportCsv(input)
}
