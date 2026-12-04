"use client"

import { useCallback, useMemo, useRef, useState, type RefObject } from "react"
import type { Connection, Edge, ReactFlowInstance } from "@xyflow/react"
import { toast } from "@/lib/toast"
import {
  buildParticleLink,
  type ParticleLinkInput,
} from "../lib/connection-editing"
import type {
  ParticleConnection,
  ParticleGraph,
  ParticleOperation,
  ParticleResult,
} from "../types"
import type { useParticleSession } from "./use-particle-session"

type Input = {
  session: ReturnType<typeof useParticleSession>
  flow: RefObject<ReactFlowInstance | null>
  flush: () => Promise<boolean>
  dirty: RefObject<boolean>
  visibleToolIds: readonly string[]
  blocked: boolean
}

export function useParticleConnections(input: Input) {
  const latest = useRef(input)
  latest.current = input
  const running = useRef(false)
  const [preview, setPreview] = useState<{
    workspaceId: string
    connection: ParticleConnection
  } | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const valid = useCallback((connection: Connection | Edge) => {
    const { session, blocked } = latest.current
    const graph = session.getCurrentGraph()
    return Boolean(
      graph &&
      session.editable &&
      !blocked &&
      buildParticleLink(
        graph,
        connection,
        crypto.randomUUID(),
        latest.current.visibleToolIds
      ).ok
    )
  }, [])
  const perform = useCallback(
    async (
      build: (graph: ParticleGraph) => ParticleResult<ParticleOperation[]>,
      success: string,
      optimistic?: ParticleConnection
    ) => {
      const { session, blocked, dirty, flush } = latest.current
      if (running.current || !session.editable || blocked) return false
      if (dirty.current) {
        setMessage(
          "Save or discard the open Particle edits before changing connections."
        )
        toast.error(
          "Save or discard the open Particle edits before changing connections."
        )
        return false
      }
      running.current = true
      setMessage(null)
      if (optimistic && session.graph)
        setPreview({
          workspaceId: session.graph.workspaceId,
          connection: optimistic,
        })
      try {
        if (
          !(await flush()) ||
          latest.current.blocked ||
          latest.current.dirty.current
        )
          return false
        const graph = latest.current.session.getCurrentGraph()
        if (!graph || graph.workspaceId !== session.graph?.workspaceId)
          return false
        const result = build(graph)
        if (!result.ok) {
          setMessage(result.error)
          toast.error(result.error)
          return false
        }
        const receipt = await latest.current.session.commitBatch({
          id: crypto.randomUUID(),
          workspaceId: graph.workspaceId,
          baseRevision: graph.revision,
          requireExactRevision: true,
          operations: result.value,
        })
        if (!receipt) {
          toast.error(
            "Connection change was not confirmed. Check the save status and retry."
          )
          setMessage(
            "Connection change was not confirmed. Check the save status and retry."
          )
          return false
        }
        const selected = latest.current.session.selectedId
        if (
          selected &&
          !receipt.graph.particles.some((item) => item.id === selected)
        )
          latest.current.session.select(null)
        setMessage(success)
        return true
      } catch {
        toast.error(
          "Unable to change connections. Check the save status and retry."
        )
        setMessage(
          "Unable to change connections. Try again after checking the save status."
        )
        return false
      } finally {
        setPreview(null)
        running.current = false
      }
    },
    []
  )
  const connect = useCallback(
    (connection: ParticleLinkInput) => {
      const graph = latest.current.session.getCurrentGraph()
      if (!graph) return Promise.resolve(false)
      const id = crypto.randomUUID()
      const initial = buildParticleLink(
        graph,
        connection,
        id,
        latest.current.visibleToolIds
      )
      if (!initial.ok) {
        toast.error(initial.error)
        return Promise.resolve(false)
      }
      return perform(
        (current) => {
          const result = buildParticleLink(
            current,
            connection,
            id,
            latest.current.visibleToolIds
          )
          return result.ok
            ? {
                ok: true,
                value: [
                  {
                    kind: "put_connection",
                    connection: result.value,
                    expectedRevision: null,
                  },
                ],
              }
            : result
        },
        "Connection saved.",
        initial.value
      )
    },
    [perform]
  )
  const disconnect = useCallback(
    (id: string, expectedRevision: number) =>
      perform((graph) => {
        const edge = graph.connections.find((item) => item.id === id)
        return edge && edge.revision === expectedRevision
          ? {
              ok: true,
              value: [
                {
                  kind: "remove_connection",
                  id,
                  expectedRevision: edge.revision,
                },
              ],
            }
          : {
              ok: false,
              code: "conflict",
              error: "This connection has already changed. Refresh the plan.",
            }
      }, "Disconnected. You can undo this change."),
    [perform]
  )
  return useMemo(
    () => ({
      preview:
        preview && preview.workspaceId === input.session.graph?.workspaceId
          ? preview.connection
          : null,
      valid,
      connect,
      disconnect,
      message,
    }),
    [
      preview,
      input.session.graph?.workspaceId,
      valid,
      connect,
      disconnect,
      message,
    ]
  )
}
