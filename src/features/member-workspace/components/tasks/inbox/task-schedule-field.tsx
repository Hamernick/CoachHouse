"use client"

import { useMemo, useRef, useState } from "react"
import { Arrow as PopoverArrow } from "@radix-ui/react-popover"
import { X } from "lucide-react"
import { WheelPicker, WheelPickerWrapper } from "@/components/wheel-picker"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import styles from "./task-schedule-field.module.css"

const pad = (number: number) => String(number).padStart(2, "0")
const hours = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: String(i + 1) }))
const minutes = [0, 15, 30, 45].map(value => ({ value, label: pad(value) }))
const periods = ["AM", "PM"].map(value => ({ value, label: value }))
const wheel = { visibleCount: 20, optionItemHeight: 32 }
const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" })
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })

function localValue(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function dateOptions(center: string, minimum?: string) {
  if (!center) return []
  const date = new Date(center + "T12:00")
  const today = localValue(new Date()).slice(0, 10)
  date.setDate(date.getDate() - 45)
  return Array.from({ length: 91 }, () => {
    const value = localValue(date).slice(0, 10)
    const label = value === today ? "Today" : dayFormat.format(date).replaceAll(",", "")
    date.setDate(date.getDate() + 1)
    return { value, label, disabled: Boolean(minimum && value < minimum) }
  })
}

export function TaskScheduleField({ label, value, start, change }: {
  label: "Start" | "Due"; value: string; start?: string; change: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState("")
  const [center, setCenter] = useState("")
  const wheels = useRef<HTMLDivElement>(null)
  const [day, time = "00:00"] = draft.split("T")
  const [hour, minute] = time.split(":").map(Number)
  const period = hour >= 12 ? "PM" : "AM"
  const minimum = start?.slice(0, 10)
  const days = useMemo(() => dateOptions(center, minimum), [center, minimum])

  function choose(next: string) {
    const date = new Date(next)
    if (Number.isNaN(date.valueOf()) || !minutes.some(option => option.value === date.getMinutes())) return
    const valid = localValue(date)
    const bounded = start && valid < start ? start : valid
    const nextDay = bounded.slice(0, 10)
    if (!days.length || nextDay <= days[0].value || nextDay >= days[days.length - 1].value) setCenter(nextDay)
    setDraft(bounded)
  }

  function toggle(next: boolean) {
    if (next) {
      const date = start ? new Date(new Date(start).getTime() + 3600000) : new Date()
      date.setMinutes(Math.ceil(date.getMinutes() / 15) * 15, 0, 0)
      const initial = value && (!start || value >= start) ? value : localValue(date)
      setCenter(initial.slice(0, 10))
      setDraft(initial)
    } else {
      change(draft)
    }
    setOpen(next)
  }

  function updateTime(hours: number, minutes: number) {
    choose(day + "T" + pad(hours) + ":" + pad(minutes))
  }

  return <Popover open={open} onOpenChange={toggle}>
    <div className="flex items-center">
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" aria-label={label} className="flex h-11 min-w-0 flex-1 justify-start gap-3 rounded-none px-0 text-sm font-normal">
          <span aria-hidden className={label === "Start" ? "size-2 rounded-full bg-muted-foreground" : "size-2 rounded-full border border-muted-foreground bg-muted"} />
          <span>{label}</span>
          <PopoverAnchor asChild>
            <span className="ml-auto min-w-0 truncate text-muted-foreground">
              {value ? dayFormat.format(new Date(value)) + " at " + timeFormat.format(new Date(value)) : "Set date"}
            </span>
          </PopoverAnchor>
        </Button>
      </PopoverTrigger>
      {value && <Button type="button" variant="ghost" size="icon" aria-label={"Clear " + label.toLowerCase()} className="ml-1 size-6 text-muted-foreground" onClick={() => change("")}><X className="size-3" /></Button>}
    </div>
    <PopoverContent align="end" sideOffset={4} collisionPadding={8} arrowPadding={12} aria-label={label + " date and time"} className={styles.popover}
      onOpenAutoFocus={event => {
        event.preventDefault()
        wheels.current?.querySelector<HTMLElement>("[data-rwp]")?.focus({ preventScroll: true })
      }}
      onEscapeKeyDown={event => { event.preventDefault(); event.stopPropagation(); setOpen(false) }}
      onKeyDown={event => {
        if (event.key === "Enter") { event.preventDefault(); toggle(false) }
      }}>
      <div ref={wheels} role="group" aria-label="Date, hour, minute and AM or PM">
        <WheelPickerWrapper className={styles.wheels}>
          <WheelPicker {...wheel} options={days} value={day} onValueChange={selected => choose(selected + "T" + time)} />
          <WheelPicker {...wheel} options={hours} value={hour % 12 || 12} onValueChange={h => updateTime(h % 12 + (period === "PM" ? 12 : 0), minute)} infinite />
          <WheelPicker {...wheel} options={minutes} value={minute} onValueChange={m => updateTime(hour, m)} infinite />
          <WheelPicker {...wheel} options={periods} value={period} onValueChange={p => updateTime(hour % 12 + (p === "PM" ? 12 : 0), minute)} />
        </WheelPickerWrapper>
      </div>
      <Input aria-label={label + " date"} type="date" min={minimum} value={day} onChange={event => choose(event.target.value + "T" + time)} className="sr-only focus:not-sr-only" />
      <Input aria-label={label + " time"} type="time" step={900} value={time} onChange={event => choose(day + "T" + event.target.value)} className="sr-only focus:not-sr-only" />
      <PopoverArrow asChild>
        <svg data-slot="task-schedule-arrow" aria-hidden="true" width={14} height={7} viewBox="0 0 14 7" className={styles.arrow}>
          <path d="M0 -1H14V0L7 7L0 0Z" />
          <path d="M0.5 0.5L7 6.5L13.5 0.5" fill="none" />
        </svg>
      </PopoverArrow>
    </PopoverContent>
  </Popover>
}
