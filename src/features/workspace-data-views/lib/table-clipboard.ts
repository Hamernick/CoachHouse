export function tableClipboardText(rows: readonly (readonly string[])[]) {
  return rows.map(cells => cells.map(value =>
    /[\t\r\n"]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value
  ).join("\t")).join("\n")
}
