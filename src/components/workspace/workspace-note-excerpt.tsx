import styles from "./workspace-note-excerpt.module.css"

/** Shared read-only excerpt for canvas notes and their chat previews. */
export function WorkspaceNoteExcerpt({ content }: { content: string }) {
  const text = content.trim()
  return <span className={styles.excerpt} data-empty={!text || undefined}>{text || "Write a note…"}</span>
}
