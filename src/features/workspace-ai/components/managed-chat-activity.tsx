import LoaderCircle from "lucide-react/dist/esm/icons/loader-circle"

export function ManagedChatActivity({ steps }: { steps: readonly string[] }) {
  const latest = steps.at(-1) ?? "Thinking…"
  const status = <span role="status" aria-label="Assistant activity" aria-atomic="true" className="inline-flex items-center gap-2">
    <LoaderCircle aria-hidden className="size-3.5 shrink-0 motion-safe:animate-spin" />{latest}
  </span>
  return steps.length > 1
    ? <details className="text-xs text-muted-foreground">
        <summary className="w-fit cursor-pointer rounded-sm focus-visible:outline-ring">{status}</summary>
        <ol aria-label="Earlier activity" className="mt-1 space-y-1 border-l border-border pl-3">
          {steps.slice(0, -1).map((step, index) => <li key={index}>{step}</li>)}
        </ol>
      </details>
    : <div className="text-xs text-muted-foreground">{status}</div>
}

export function ManagedChatActivityDetails({ steps }: { steps: readonly string[] }) {
  if (!steps.some(step => step !== "Thinking…" && step !== "Preparing a reply…")) return null
  return <details className="mb-1 text-xs text-muted-foreground">
    <summary className="w-fit cursor-pointer rounded-sm focus-visible:outline-ring">Activity</summary>
    <ol className="mt-1 space-y-1 border-l border-border pl-3">
      {steps.map((step, index) => <li key={index}>{step}</li>)}
    </ol>
  </details>
}
