"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { useChatRecovery } from "../hooks/use-chat-recovery"
import { checkManagedChatDelivery } from "../managed-delivery-recovery-action"
import type { NewObjectiveTarget } from "../research-types"

type Props = { recoverOnLoad?: boolean; userId: string; runId: string; target: NewObjectiveTarget; onResolved?: () => void; onNewChat: () => void }
type DeliveryState = Awaited<ReturnType<typeof checkManagedChatDelivery>>["deliveryState"]
const message: Record<DeliveryState, string> = {
  unconfirmed: "Your message is saved. Coach House couldn’t recover a reply from OpenAI.",
  unavailable: "Status is unavailable. Try checking again.",
  provider_working: "The provider confirmed that this turn is active.",
  terminal_observed: "The provider finished this turn. Its result is awaiting reconciliation.",
  settled: "This turn has been reconciled.",
}

function ScopedDeliveryStatus({ runId, target, recoverOnLoad, onResolved, onNewChat }: Props) {
  const [state, setState] = useState<DeliveryState>("unconfirmed")
  const [pending, setPending] = useState(false)
  const [checked, setChecked] = useState(false)
  const generation = useRef(0), inFlight = useRef(false)
  useEffect(() => () => { generation.current++; inFlight.current = false }, [])
  async function check() {
    if (inFlight.current) return
    inFlight.current = true
    const request = ++generation.current
    setPending(true)
    try {
      const result = await checkManagedChatDelivery(runId, target)
      if (request !== generation.current) return
      setChecked(true)
      setState(result.deliveryState)
      if (result.deliveryState === "settled" || (result.deliveryState === "terminal_observed" && state !== "terminal_observed")) onResolved?.()
    } catch { if (request === generation.current) setState("unavailable") }
    finally {
      if (request === generation.current) { inFlight.current = false; setPending(false) }
    }
  }
  useChatRecovery(Boolean(recoverOnLoad) && (!checked || state === "provider_working"), check)
  return <div className="flex flex-wrap items-center gap-2">
    <span role="status" className="text-sm text-muted-foreground">{pending ? "Checking delivery…" : checked && state === "unconfirmed" ? "Checked just now. Your message is saved, but no reply could be recovered." : message[state]}</span>
    <Button type="button" size="sm" variant="outline" onClick={onNewChat}>Open new chat</Button>
    {state !== "settled" && <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => void check()}>Check status</Button>}
  </div>
}

export function ManagedDeliveryStatus(props: Props) {
  const { userId, runId, target } = props
  return <ScopedDeliveryStatus key={JSON.stringify([userId, runId, target.organizationId, target.canvasId, target.revision])} {...props} />
}
