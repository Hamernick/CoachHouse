import marks from "./format-marks/marks.module.css"
import { IconCheck } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export const tileSurface = "relative isolate grid aspect-[7/5] w-full place-items-center overflow-hidden rounded-2xl bg-muted text-foreground dark:bg-[#222] group-data-[selected=true]/card:after:pointer-events-none group-data-[selected=true]/card:after:absolute group-data-[selected=true]/card:after:inset-0 group-data-[selected=true]/card:after:z-20 group-data-[selected=true]/card:after:rounded-[inherit] group-data-[selected=true]/card:after:border-2 group-data-[selected=true]/card:after:border-foreground dark:group-data-[selected=true]/card:after:border-white"
export const tileCaption = "mt-2 flex h-5 max-w-full items-center justify-center gap-1.5 px-1 text-center text-sm leading-5 font-normal"
const revealControl = "absolute z-20 p-0 transition-opacity motion-reduce:transition-none [@media(hover:hover)]:opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 data-[state=open]:opacity-100"
export const tileAction = cn(revealControl, "size-7 rounded-full bg-neutral-200 hover:bg-neutral-300 dark:bg-[#383838] dark:text-neutral-200 dark:hover:bg-neutral-700 [@media(pointer:coarse)]:size-11")
export const tileMenu = "w-56 max-w-[calc(100vw-1rem)] rounded-2xl border-border/70 bg-popover/95 p-2 shadow-lg backdrop-blur-md dark:border-white/10 dark:bg-[#222]/95 [&_[role=menuitem]]:min-h-9 [&_[role=menuitem]]:gap-2 [&_[role=menuitem]]:rounded-lg [&_[role=separator]]:mx-2 [&_[role=separator]]:my-1.5 [@media(pointer:coarse)]:[&_[role=menuitem]]:min-h-11"

export function DocumentTileSelect({ name, selected, onToggle, disabled, list, drive }: {
  name: string
  selected: boolean
  onToggle: () => void
  disabled?: boolean
  list?: boolean
  drive?: boolean
}) {
  return <Button type="button" size="icon" variant="ghost"
    className={cn(revealControl, "right-0 bottom-7 size-11 rounded-full bg-transparent shadow-none hover:bg-transparent dark:hover:bg-transparent", list && "top-1/2 right-auto bottom-auto left-0 h-11 w-8 -translate-y-1/2", (selected || drive) && "[@media(hover:hover)]:opacity-100")}
    aria-label={`${selected ? "Deselect" : "Select"} ${name}`} aria-pressed={selected} aria-description={drive ? "Google Drive file" : undefined} title={drive ? `Google Drive · ${selected ? "Deselect" : "Select"} ${name}` : undefined}
    disabled={disabled} onClick={onToggle}>
    <span aria-hidden className={cn("grid size-[18px] place-items-center rounded-full bg-[#bdbdbd]", list && "size-4 rounded-[3px] border border-muted-foreground/55 bg-transparent", drive && "bg-white", selected && "bg-foreground text-background dark:bg-white dark:text-black")}>
      {selected ? <IconCheck stroke={3.2} className="size-3.5" /> : drive && <span className={cn("size-3.5", marks.drive)} />}
    </span>
  </Button>
}
