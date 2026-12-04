import styles from "./workspace-particle-frame.module.css"

/** Shared shape, spacing and interaction states for particle frames. */
const corner = `rounded-[var(--particle-corner-radius)] ${styles.geometry}`
const frameInset = "p-[var(--particle-frame-padding)]"

export const WORKSPACE_PARTICLE_CHROME = {
  corner,
  frameInset,
  insetCorner: styles.insetCorner,
  flush: styles.flush,
  collection: styles.collection,
  root: `flex flex-col gap-0 ${corner} ${frameInset} shadow-none data-[selected=true]:ring-2 data-[selected=true]:ring-ring [.react-flow__node:focus-visible_&]:ring-2 [.react-flow__node:focus-visible_&]:ring-ring`,
  header:
    "h-8 shrink-0 items-center gap-2 px-2.5 [@media(pointer:coarse)]:h-auto [@media(pointer:coarse)]:min-h-11",
  title: "truncate text-sm leading-5 font-semibold",
  body: `border-border/60 bg-background border p-3 ${styles.insetCorner}`,
  footer: "justify-between gap-2 px-3 py-2 text-xs",
  headerControls:
    "[&_[data-slot=button]]:size-7 [@media(pointer:coarse)]:[&_[data-slot=button]]:size-11",
  action: "h-7 [@media(pointer:coarse)]:min-h-11",
} as const
