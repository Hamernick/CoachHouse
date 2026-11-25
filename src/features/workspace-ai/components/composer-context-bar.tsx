"use client"

import { useContext, useEffect, useRef, useState } from "react"
import { ChevronDown, FileText, FolderOpen, LayoutGrid, List, Plus, Target } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { WorkComposerContext, useWorkObjectiveCommand } from "@/components/workspace/work-composer-context"
import type { ComposerContextControl, ComposerContextItem } from "@/lib/workspace/composer-context"
import { cn } from "@/lib/utils"

type Props = {
  disabled: boolean
  mode: "all" | "native" | "none"
  search: ComposerContextControl["search"]
  attach: (file: ComposerContextItem) => string | null
  upload?: () => void
  focusMessage: () => void
}

const actionClass = "min-w-0 max-w-48 justify-start gap-1.5 text-muted-foreground hover:text-foreground [@media(pointer:coarse)]:min-h-11"
const popoverClass = "w-[min(20rem,var(--radix-popover-content-available-width))] overflow-hidden rounded-xl p-0 shadow-lg"
const rowClass = "min-h-8 gap-2 [@media(pointer:coarse)]:min-h-11"

function ObjectivePicker({ disabled, focusMessage }: Pick<Props, "disabled" | "focusMessage">) {
  const work = useContext(WorkComposerContext)
  const startObjective = useWorkObjectiveCommand()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const startAfterClose = useRef(false)
  return <Popover open={open} onOpenChange={next => {
    if (next) setQuery("")
    setOpen(next)
  }}>
    <PopoverTrigger asChild>
      <Button type="button" variant="ghost" size="sm" disabled={disabled} className={actionClass}>
        <Target aria-hidden /> Objectives <ChevronDown aria-hidden className="size-3 opacity-60" />
      </Button>
    </PopoverTrigger>
    <PopoverContent aria-label="Choose objective" side="bottom" align="start" className={popoverClass}
      onCloseAutoFocus={event => {
        if (!startAfterClose.current) return
        event.preventDefault()
        startAfterClose.current = false
        focusMessage()
        startObjective?.()
      }}>
      <Command>
        <CommandInput aria-label="Search objectives" placeholder="Search objectives…" value={query} onValueChange={setQuery} />
        <CommandList>
          <CommandEmpty>No matching objectives.</CommandEmpty>
          {startObjective && <CommandItem value="New objective" className={rowClass} onSelect={() => {
            startAfterClose.current = true
            setOpen(false)
          }}><Plus aria-hidden /> New objective</CommandItem>}
          {work?.objectives?.map(objective => <CommandItem key={objective.id} value={objective.id} keywords={[objective.title]}
            className={rowClass} onSelect={() => { if (work.openObjective?.(objective.id)) setOpen(false) }}>
            <Target aria-hidden /><span className="truncate">{objective.title}</span>
          </CommandItem>)}
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>
}

function FilesPicker({ disabled, mode, search, attach, upload, focusMessage }: Props) {
  const [surface, setSurface] = useState<"quick" | "browse" | null>(null)
  const [query, setQuery] = useState("")
  const [grid, setGrid] = useState(false)
  const [selectionError, setSelectionError] = useState("")
  const [result, setResult] = useState<{ search: Props["search"]; mode: Props["mode"]; query: string; files: ComposerContextItem[]; failed: boolean }>()
  const trigger = useRef<HTMLButtonElement>(null)
  const closeAction = useRef<"browse" | "attach" | null>(null)
  const enabled = surface !== null && mode !== "none"
  const term = query.trim()

  useEffect(() => {
    if (!enabled) return
    let active = true
    const timer = setTimeout(() => {
      void search(term).then(response => {
        if (!active) return
        const files = response.items.filter(item => item.available && item.group === "Documents" &&
          (item.id.startsWith("document:") || (mode === "all" && item.id.startsWith("file:"))))
        setResult({ search, mode, query: term, files, failed: response.unavailable.includes("Documents") })
      }).catch(() => { if (active) setResult({ search, mode, query: term, files: [], failed: true }) })
    }, term ? 150 : 0)
    return () => { active = false; clearTimeout(timer) }
  }, [enabled, mode, search, term])

  const current = enabled && result?.search === search && result.mode === mode && result.query === term ? result : null
  const files = current?.files ?? []
  const status = mode === "none" ? "Workspace files aren’t available for this chat." :
    !current ? "Loading files…" : current.failed ? "Workspace files could not be loaded." : "No matching files."
  function choose(file: ComposerContextItem) {
    const error = attach(file)
    if (error) { setSelectionError(error); return }
    closeAction.current = "attach"
    setSurface(null)
  }
  function changeQuery(value: string) {
    setSelectionError("")
    setQuery(value.slice(0, 160))
  }

  return <>
    <Popover open={surface === "quick"} onOpenChange={open => {
      if (open) {
        closeAction.current = null
        setResult(undefined)
        changeQuery("")
        setSurface("quick")
      } else setSurface(value => value === "quick" ? null : value)
    }}>
      <PopoverTrigger asChild>
        <Button ref={trigger} type="button" variant="ghost" size="sm" disabled={disabled} className={actionClass}>
          <FileText aria-hidden /> Files <ChevronDown aria-hidden className="size-3 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Choose file" side="bottom" align="start" className={popoverClass}
        onCloseAutoFocus={event => {
          const action = closeAction.current
          if (!action) return
          event.preventDefault()
          if (action === "browse") return
          closeAction.current = null
          focusMessage()
        }}>
        <Command shouldFilter={false}>
          {mode !== "none" && <CommandInput aria-label="Search workspace files" placeholder="Search workspace files…" value={query} onValueChange={changeQuery} />}
          <CommandList>
            {!files.length && <p role="status" className="px-3 py-4 text-sm text-muted-foreground">{status}</p>}
            {files.slice(0, 6).map(file => <CommandItem key={file.id} value={file.id} className={rowClass}
              onSelect={() => choose(file)}><FileText aria-hidden /><span className="truncate">{file.title}</span></CommandItem>)}
          </CommandList>
        </Command>
        {selectionError && <p role="alert" className="px-3 pb-2 text-sm text-destructive">{selectionError}</p>}
        {(mode !== "none" || upload) && <div className="flex justify-between gap-1 border-t p-1">
          {mode !== "none" && <Button type="button" variant="ghost" size="sm" onClick={() => {
            closeAction.current = "browse"
            setSurface("browse")
          }}><FolderOpen aria-hidden /> Browse all</Button>}
          {upload && <Button type="button" variant="ghost" size="sm" onClick={() => {
            upload()
            setSurface(null)
          }}>Upload file</Button>}
        </div>}
      </PopoverContent>
    </Popover>
    <Dialog open={surface === "browse"} onOpenChange={open => { if (!open) setSurface(null) }}>
      <DialogContent aria-describedby={undefined}
        className="grid max-h-[min(76dvh,40rem)] grid-rows-[auto_auto_minmax(0,1fr)] overflow-hidden p-4 sm:max-w-2xl sm:p-6"
        onCloseAutoFocus={event => {
          event.preventDefault()
          if (closeAction.current === "attach") focusMessage()
          else trigger.current?.focus({ preventScroll: true })
          closeAction.current = null
        }}>
        <DialogTitle>Workspace files</DialogTitle>
        <div className="flex min-w-0 items-center gap-2">
          <Input type="search" aria-label="Search workspace files" placeholder="Search workspace files…" value={query}
            onChange={event => changeQuery(event.target.value)} />
          <Button type="button" variant="ghost" size="icon" aria-label="List view" aria-pressed={!grid}
            className="aria-pressed:bg-muted" onClick={() => setGrid(false)}><List aria-hidden /></Button>
          <Button type="button" variant="ghost" size="icon" aria-label="Grid view" aria-pressed={grid}
            className="aria-pressed:bg-muted" onClick={() => setGrid(true)}><LayoutGrid aria-hidden /></Button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          {selectionError && <p role="alert" className="pb-2 text-sm text-destructive">{selectionError}</p>}
          {!files.length ? <p role="status" className="py-4 text-sm text-muted-foreground">{status}</p> :
            <ul className={cn("p-1", grid ? "grid grid-cols-2 gap-2 sm:grid-cols-3" : "divide-y")}>
              {files.map(file => <li className="min-w-0" key={file.id}>
                <Button type="button" variant="ghost" title={file.title}
                  className={cn("h-auto min-h-11 w-full min-w-0 justify-start gap-3 whitespace-normal text-left",
                    grid && "min-h-24 flex-col items-start gap-2 rounded-lg border py-3")}
                  onClick={() => choose(file)}>
                  <FileText aria-hidden className="text-muted-foreground" />
                  <span className="min-w-0 break-words">{file.title}</span>
                </Button>
              </li>)}
            </ul>}
        </div>
      </DialogContent>
    </Dialog>
  </>
}

export function ComposerContextBar(props: Props) {
  return <div className="mt-1 flex min-w-0 items-center gap-1 border-t pt-1" data-composer-context-bar>
    <ObjectivePicker disabled={props.disabled} focusMessage={props.focusMessage} />
    <FilesPicker {...props} />
  </div>
}
