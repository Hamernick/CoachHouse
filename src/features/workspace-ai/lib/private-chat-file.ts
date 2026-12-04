export const privateChatFilename = /^[^/\\\p{Cc}]+\.(txt|md|csv|json|pdf|docx)$/iu
export const privatePdfBytes = 15 * 1024 * 1024
export const privateDocxBytes = 2 * 1024 * 1024

export function privateFileByteLimit(name: string) {
  if (name.length > 120 || !privateChatFilename.test(name)) return 0
  if (/\.pdf$/i.test(name)) return privatePdfBytes
  if (/\.docx$/i.test(name)) return privateDocxBytes
  return 8000
}

export function privateFileCoverage(name: string) {
  if (/\.pdf$/i.test(name)) return "Embedded page text only. Images and scanned text are excluded."
  if (/\.docx$/i.test(name)) return "Document text only. Images are excluded."
  return null
}
