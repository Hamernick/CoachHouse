"use client"

import { lazy, Suspense, useCallback, useContext, useEffect, useRef, useState, type DragEvent } from "react"
import FileSpreadsheet from "lucide-react/dist/esm/icons/file-spreadsheet"
import LoaderCircle from "lucide-react/dist/esm/icons/loader-circle"
import { Button } from "@/components/ui/button"
import { Empty } from "@/components/ui/empty"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import { isSpreadsheetFileName, SPREADSHEET_ACCEPT, SPREADSHEET_MAX_BYTES, type RegisterWorkspaceSpreadsheetDrop } from "@/lib/workspace/spreadsheet-file"
import { DataViewFileLibraryScopeContext } from "../hooks/data-view-canvas-context"

const TableSourceFilePicker = lazy(() => import("./table-source-file-picker"))

export function WorkspaceDataViewEmpty({ organizationId, editable, reviewing, onFile, registerFileDrop }: {
  organizationId: string
  editable: boolean
  reviewing: boolean
  onFile: (file: File) => void
  registerFileDrop?: RegisterWorkspaceSpreadsheetDrop
}) {
  const fileScope = useContext(DataViewFileLibraryScopeContext)
  const scope = fileScope?.organizationId === organizationId ? fileScope : undefined
  const target = useRef<HTMLDivElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | null>(null)
  const [picking, setPicking] = useState(false)
  const [reading, setReading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState("")
  const receive = useCallback((file: File) => {
    if (!isSpreadsheetFileName(file.name)) {
      setError("Choose a CSV or XLSX file.")
      return false
    }
    if (!file.size || file.size > SPREADSHEET_MAX_BYTES) {
      setError("Choose a nonempty spreadsheet under 1 MB.")
      return false
    }
    setError("")
    setPicking(false)
    onFile(file)
    return true
  }, [onFile])

  useEffect(() => {
    if (!editable || reviewing || !scope || !target.current || !registerFileDrop) return
    const unregister = registerFileDrop(target.current, async file => {
      if (file.organizationId !== scope.organizationId || file.userId !== scope.userId || request.current) return false
      const controller = new AbortController()
      request.current = controller
      setReading(true)
      setError("")
      try {
        const contents = await file.read(controller.signal)
        return !controller.signal.aborted && receive(contents)
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Couldn’t read the file.")
        return false
      } finally {
        if (request.current === controller) {
          request.current = null
          setReading(false)
        }
      }
    })
    return () => {
      unregister?.()
      request.current?.abort()
    }
  }, [editable, reviewing, scope, receive, registerFileDrop])

  function captureFiles(event: DragEvent) {
    if (!editable || !event.dataTransfer.types.includes("Files")) return false
    event.preventDefault()
    event.stopPropagation()
    return true
  }

  const disabled = reading || reviewing
  const button = <Button type="button" size="sm" variant="outline" disabled={disabled}
    className="nodrag nopan rounded-full bg-background px-3 [@media(pointer:coarse)]:min-h-11"
    onClick={scope ? undefined : () => upload.current?.click()}>
    {reading && <LoaderCircle aria-hidden className="motion-safe:animate-spin" />}Add source
  </Button>

  return <div ref={target} role="group" aria-label="Table source" aria-busy={reading || undefined}
    className="nodrag nopan flex h-full min-h-0 min-w-0 flex-col p-2"
    onDragOver={event => {
      if (!captureFiles(event)) return
      event.dataTransfer.dropEffect = disabled ? "none" : "copy"
      if (!disabled) setDragging(true)
    }}
    onDragLeave={event => {
      if (!captureFiles(event)) return
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false)
    }}
    onDrop={event => {
      if (!captureFiles(event)) return
      setDragging(false)
      if (disabled) return
      const files = event.dataTransfer.files
      if (files.length !== 1) { setError("Drop one CSV or XLSX file at a time."); return }
      receive(files[0])
    }}>
    <Empty data-table-source-empty variant="subtle" size="sm"
      className={cn("min-h-0 flex-1 gap-1.5 rounded-xl px-2 py-2 shadow-none [&>div:first-child]:size-7 [&>div:last-child]:mt-0.5 [&>h3]:text-xs [&>p]:text-[11px] [&>p]:leading-tight",
        dragging && "border-ring bg-accent", "in-[[data-library-drag-over]]:border-ring in-[[data-library-drag-over]]:bg-accent")}
      icon={<FileSpreadsheet aria-hidden className="size-4" />}
      title="No table source"
      description={editable ? "Drop a CSV or Excel file here." : "An editor can add a source."}
      actions={editable && (scope ? <Popover open={picking} onOpenChange={setPicking}>
        <PopoverTrigger asChild>{button}</PopoverTrigger>
        {picking && <PopoverContent aria-label="Choose a spreadsheet" className="w-80 max-w-[calc(100vw-2rem)] overflow-hidden p-0">
          <Suspense fallback={<p role="status" className="p-3 text-sm text-muted-foreground">Loading files…</p>}>
            <TableSourceFilePicker scope={scope} onFile={receive} onUpload={() => upload.current?.click()} />
          </Suspense>
        </PopoverContent>}
      </Popover> : button)} />
    {error && <p role="alert" className="px-1 pt-1 text-center text-xs text-destructive">{error}</p>}
    {editable && <input ref={upload} hidden type="file" accept={SPREADSHEET_ACCEPT} onChange={event => {
      const file = event.currentTarget.files?.[0]
      if (file && !disabled) { setPicking(false); receive(file) }
      event.currentTarget.value = ""
    }} />}
  </div>
}
