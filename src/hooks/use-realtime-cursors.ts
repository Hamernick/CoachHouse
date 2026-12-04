import { REALTIME_SUBSCRIBE_STATES, type RealtimeChannel } from "@supabase/supabase-js"
import { useCallback, useEffect, useRef, useState } from "react"

import { createClient } from "@/lib/supabase/client"

import { onlineWorkspaceMembers, workspacePresenceKeys, type WorkspaceMemberPresence } from "./workspace-member-presence"

const useThrottleCallback = <Params extends unknown[], Return>(
  callback: (...args: Params) => Return,
  delay: number,
) => {
  const lastCallRef = useRef(0)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  return useCallback(
    (...args: Params) => {
      const now = Date.now()
      const remaining = delay - (now - lastCallRef.current)

      if (remaining <= 0) {
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current)
          timeoutRef.current = null
        }
        lastCallRef.current = now
        callback(...args)
        return
      }

      if (!timeoutRef.current) {
        timeoutRef.current = setTimeout(() => {
          timeoutRef.current = null
          lastCallRef.current = Date.now()
          callback(...args)
        }, remaining)
      }
    },
    [callback, delay],
  )
}

const EVENT_NAME = "realtime-cursor-move"

type CursorEventPayload = {
  position: {
    x: number
    y: number
  }
  user: {
    id: string
    name: string
  }
  color: string
  timestamp: number
}

export type RealtimeConnectionState = "connecting" | "live" | "degraded"

export function resolveRealtimeCursorConnectionState({
  networkAvailable,
  subscribeStatus,
}: {
  networkAvailable: boolean
  subscribeStatus: string | null
}): RealtimeConnectionState {
  if (!networkAvailable) return "degraded"
  if (subscribeStatus === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) return "live"
  if (
    subscribeStatus === REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR ||
    subscribeStatus === REALTIME_SUBSCRIBE_STATES.TIMED_OUT ||
    subscribeStatus === REALTIME_SUBSCRIBE_STATES.CLOSED
  ) {
    return "degraded"
  }
  return "connecting"
}

function generateColor() {
  return `hsl(${Math.floor(Math.random() * 360)}, 100%, 70%)`
}

function generateUserId() {
  const maybeId = globalThis.crypto?.randomUUID?.()
  if (maybeId) return maybeId
  return `cursor-${Math.floor(Math.random() * 1_000_000)}`
}

function isNavigatorOnline() {
  if (typeof navigator === "undefined") return true
  return navigator.onLine
}

export const useRealtimeCursors = ({
  roomName,
  username,
  throttleMs,
  memberPresence,
  suspendPublishing = false,
}: {
  roomName: string
  username: string
  throttleMs: number
  memberPresence?: WorkspaceMemberPresence
  suspendPublishing?: boolean
}) => {
  const [color] = useState(generateColor)
  const [userId] = useState(generateUserId)
  const [cursors, setCursors] = useState<Record<string, CursorEventPayload>>({})
  const [connectionState, setConnectionState] = useState<RealtimeConnectionState>("connecting")
  const [networkAvailable, setNetworkAvailable] = useState(isNavigatorOnline)

  const channelRef = useRef<RealtimeChannel | null>(null)
  const payloadRef = useRef<CursorEventPayload | null>(null)
  const safeRoomName = roomName.trim().length > 0 ? roomName.trim() : "workspace"

  const publishCursor = useCallback(
    (event: MouseEvent) => {
      if (suspendPublishing) return
      if (document.visibilityState !== "visible") return
      const payload: CursorEventPayload = {
        position: {
          x: event.clientX,
          y: event.clientY,
        },
        user: {
          id: userId,
          name: username,
        },
        color,
        timestamp: Date.now(),
      }

      payloadRef.current = payload
      channelRef.current?.send({
        type: "broadcast",
        event: EVENT_NAME,
        payload,
      })
    },
    [color, suspendPublishing, userId, username],
  )

  const handleMouseMove = useThrottleCallback(publishCursor, throttleMs)

  useEffect(() => {
    if (typeof window === "undefined") return

    const handleOnline = () => setNetworkAvailable(true)
    const handleOffline = () => setNetworkAvailable(false)

    window.addEventListener("online", handleOnline)
    window.addEventListener("offline", handleOffline)

    return () => {
      window.removeEventListener("online", handleOnline)
      window.removeEventListener("offline", handleOffline)
    }
  }, [])

  useEffect(() => {
    if (!networkAvailable) {
      setConnectionState(
        resolveRealtimeCursorConnectionState({
          networkAvailable,
          subscribeStatus: null,
        }),
      )
      setCursors({})
      channelRef.current = null
      return
    }

    const supabase = createClient()
    const channel = supabase.channel(safeRoomName)
    setConnectionState(
      resolveRealtimeCursorConnectionState({
        networkAvailable,
        subscribeStatus: null,
      }),
    )

    let disposed = false
    let subscribed = false
    let generation = 0
    let keys = new Map<string, string>()
    const roster = memberPresence ? workspacePresenceKeys(safeRoomName, memberPresence.memberIds) : null
    const syncPresence = () => {
      if (!disposed && subscribed && memberPresence) {
        memberPresence.onChange(onlineWorkspaceMembers(keys, channel.presenceState<{ memberKey?: string }>()))
      }
    }

    channel
      .on("presence", { event: "sync" }, syncPresence)
      .on("presence", { event: "leave" }, (event: { leftPresences: Array<{ key: string }> }) => {
        for (const presence of event.leftPresences) {
          setCursors((previous) => {
            if (!previous[presence.key]) return previous
            const next = { ...previous }
            delete next[presence.key]
            return next
          })
        }
      })
      .on("presence", { event: "join" }, () => {
        if (suspendPublishing || !payloadRef.current) return
        channelRef.current?.send({
          type: "broadcast",
          event: EVENT_NAME,
          payload: payloadRef.current,
        })
      })
      .on("broadcast", { event: EVENT_NAME }, (event: { payload: CursorEventPayload }) => {
        if (event.payload.user.id === userId) return
        setCursors((previous) => ({
          ...previous,
          [event.payload.user.id]: event.payload,
        }))
      })
      .subscribe(async (status: string) => {
        if (disposed) return
        const attempt = ++generation
        const nextConnectionState = resolveRealtimeCursorConnectionState({
          networkAvailable,
          subscribeStatus: status,
        })

        subscribed = nextConnectionState === "live"
        if (subscribed) {
          if (roster) keys = await roster
          if (disposed || attempt !== generation) return
          const memberKey = !suspendPublishing && memberPresence ? keys.get(memberPresence.viewerId) : undefined
          channelRef.current = channel
          await channel.track({ key: userId, ...(memberKey && { memberKey }) })
          if (disposed || attempt !== generation) return
          syncPresence()
          setConnectionState(nextConnectionState)
          return
        }

        memberPresence?.onChange(new Set())
        if (nextConnectionState === "degraded") {
          setConnectionState(nextConnectionState)
          setCursors({})
          channelRef.current = null
          return
        }

        setConnectionState(nextConnectionState)
      })

    return () => {
      disposed = true
      memberPresence?.onChange(new Set())
      void channel.unsubscribe()
      channelRef.current = null
      setCursors({})
      setConnectionState("connecting")
    }
  }, [memberPresence, networkAvailable, safeRoomName, suspendPublishing, userId])

  useEffect(() => {
    const timer = window.setInterval(() => {
      const cutoff = Date.now() - 15_000
      setCursors((previous) => {
        let changed = false
        const next: Record<string, CursorEventPayload> = {}

        for (const [id, payload] of Object.entries(previous)) {
          if (payload.timestamp >= cutoff) {
            next[id] = payload
            continue
          }
          changed = true
        }

        return changed ? next : previous
      })
    }, 5_000)

    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (suspendPublishing) return
    window.addEventListener("mousemove", handleMouseMove)
    return () => window.removeEventListener("mousemove", handleMouseMove)
  }, [handleMouseMove, suspendPublishing])

  return { cursors, connectionState }
}
