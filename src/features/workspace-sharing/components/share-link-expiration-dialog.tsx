"use client"

import { useId, useState } from "react"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { ParticleButton as Button, ParticleInput as Input } from "@/components/ui/particle-ui"
import { Field, FieldLabel } from "@/components/ui/field"
import { calendarUtcDateTime } from "@/features/workspace-particles"

export function ShareLinkExpirationDialog({ initialValue, onApply, onClose, onReturnFocus }: {
  initialValue: string
  onApply: (value: string) => void
  onClose: () => void
  onReturnFocus: () => void
}) {
  const id = useId()
  const [value, setValue] = useState(initialValue)
  const [error, setError] = useState("")
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent className="particle-ui gap-4 rounded-3xl sm:max-w-sm" onCloseAutoFocus={event => { event.preventDefault(); onReturnFocus() }}>
      <DialogTitle>Link expiration</DialogTitle>
      <DialogDescription>Your choice takes effect when you publish or update the page.</DialogDescription>
      <form className="space-y-4" onSubmit={event => {
        event.preventDefault()
        const utc = calendarUtcDateTime(value)
        if (value && (!utc || Date.parse(utc) <= Date.now())) {
          setError("Choose a future date and time.")
          return
        }
        onApply(value)
        onClose()
      }}>
        <Field>
          <FieldLabel htmlFor={id}>Link expires</FieldLabel>
          <Input id={id} name="public-link-expiry" size="2xl" type="datetime-local" step={60} value={value}
            aria-describedby={`${id}-zone`} aria-invalid={Boolean(error)} onChange={event => { setValue(event.target.value); setError("") }} />
          <span id={`${id}-zone`} className="text-muted-foreground text-xs">{Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll("_", " ")}</span>
          {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
        </Field>
        <div className="flex items-center justify-between gap-2">
          <Button color="primary" type="button" variant="ghost" size="lg" disabled={!value} onClick={() => { setValue(""); setError("") }}>Clear expiry</Button>
          <Button color="primary" type="submit" size="lg" className="rounded-full">Done</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>
}
