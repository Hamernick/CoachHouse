"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react"
import { useCanvasParticleSources } from "@/components/workspace/workspace-canvas-source-context"
import { toast } from "@/lib/toast"
import { notifyNotesChanged } from "@/lib/modules/notes-events"
import { getParticleNotes, NOTE_PLACEMENT_REMOVED_EVENT } from "../lib/particle-notes"
import { prepareNoteParticleTransport, type ParticleTransportBatch } from "../lib/particle-command"
import { particleCreationConflict } from "../lib/particle-event"
import { useParticleResearch, type ResearchTransport } from "./use-particle-research"
import { useParticleCalendarInvalidation } from "./use-particle-calendar-invalidation"
import { applyParticleBatch } from "../lib/graph-operations"
import { readParticleGraph } from "../lib/graph-validation"
import { createParticle } from "../lib/particle-registry"
import { registeredParticleWrite } from "../lib/particle-content-operations"
import {
  createParticleHistory,
  type ParticleHistoryDirection,
} from "../lib/particle-history"
import type {
  Particle,
  ParticleBatch,
  ParticleCommit,
  ParticleGraph,
  ParticleOperation,
  ParticlePosition,
  ParticleResult,
  ParticleType,
} from "../types"

export type ParticleTransport = (
  batch: ParticleTransportBatch
) => Promise<ParticleResult<ParticleCommit>>

type BoardPlacementObserver = (placements: NonNullable<ParticleCommit["boardPlacements"]>) => void

function isScopedPlacement(batch: ParticleBatch | null, request: ParticleTransportBatch | null) {
  return Boolean(batch?.boardMoves?.length || (request && "notePlacement" in request))
}

function useParticlePlacementScope(workspaceId: string, transport: ParticleTransport, canEdit: boolean, onBoardPlacements?: BoardPlacementObserver) {
  const mounted = useRef(false)
  const epoch = useRef(0)
  const latest = useRef({ workspaceId, transport, canEdit, onBoardPlacements })
  latest.current = { workspaceId, transport, canEdit, onBoardPlacements }
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const matches = useCallback(() =>
    mounted.current && latest.current.workspaceId === workspaceId && latest.current.transport === transport &&
    latest.current.canEdit, [workspaceId, transport])
  const capture = useCallback(() => {
    const ticket = epoch.current
    return () => ticket === epoch.current && matches()
  }, [matches])
  const invalidate = useCallback(() => { epoch.current++ }, [])
  return { mounted, latest, matches, capture, invalidate }
}

function useParticleSelectionState() {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectionRequest, setSelectionRequest] = useState(0)
  const select = useCallback((id: string | null) => {
    setSelectedId(id)
    setSelectionRequest((value) => value + 1)
  }, [])
  return { selectedId, selectionRequest, select }
}

type ParticleSessionOptions = {
  workspaceId: string
  stored: unknown
  canEdit: boolean
  transport: ParticleTransport
  researchTransport?: ResearchTransport
  refreshOnMount?: boolean
  load: () => Promise<ParticleResult<ParticleGraph>>
  onBoardPlacements?: BoardPlacementObserver
}

export function useParticleSession({
  workspaceId,
  stored,
  canEdit,
  transport,
  researchTransport,
  refreshOnMount = false,
  load,
  onBoardPlacements,
}: ParticleSessionOptions) {
  const initial = useMemo(
    () => readParticleGraph(stored, workspaceId),
    [stored, workspaceId]
  )
  const [result, setResult] = useState(initial)
  const sourceRevision = initial.ok ? initial.value.revision : null
  useParticleCalendarInvalidation(result.ok ? result.value : null)
  const [optimistic, setOptimistic] = useState<ParticleGraph | null>(null)
  const graph = optimistic?.workspaceId === workspaceId ? optimistic : result.ok ? result.value : null
  useCanvasParticleSources(graph)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const { selectedId, selectionRequest, select } = useParticleSelectionState()
  const current = useRef(result)
  const deniedWorkspace = useRef<string | null>(null)
  const inFlight = useRef(false)
  const { mounted, latest: placementScope, matches, capture, invalidate } =
    useParticlePlacementScope(workspaceId, transport, canEdit, onBoardPlacements)
  const priorScope = useRef({ transport, workspaceId })
  const retryBatch = useRef<ParticleBatch | null>(null)
  const retryTransport = useRef<ParticleTransportBatch | null>(null)
  const retryOptimistic = useRef(false)
  const retryDirection = useRef<ParticleHistoryDirection | undefined>(undefined)
  const history = useMemo(() => createParticleHistory(workspaceId), [workspaceId])
  useEffect(() => {
    if (priorScope.current.transport === transport && priorScope.current.workspaceId === workspaceId) return
    priorScope.current = { transport, workspaceId }
    if (!isScopedPlacement(retryBatch.current, retryTransport.current)) return
    invalidate()
    retryBatch.current = null; retryTransport.current = null; inFlight.current = false
    setPending(false); setOptimistic(null); setError(null)
    deniedWorkspace.current = null; setResult(initial); current.current = initial; select(null)
  }, [transport, workspaceId, initial, select, invalidate])
  useEffect(() => {
    if (canEdit || !isScopedPlacement(retryBatch.current, retryTransport.current)) return
    invalidate(); inFlight.current = false; setPending(false); setOptimistic(null)
  }, [canEdit, invalidate])
  const historyState = history.snapshot(result.ok ? result.value : null)
  current.current = result
  useEffect(() => {
    if (inFlight.current || deniedWorkspace.current === workspaceId) return
    setResult((previous) =>
      !previous.ok ||
      !initial.ok ||
      previous.value.workspaceId !== initial.value.workspaceId ||
      initial.value.revision > previous.value.revision
        ? initial
        : previous
    )
  }, [initial, pending, workspaceId])
  const loadCurrentGraph = useCallback(async (isCurrent?: () => boolean) => {
    try {
      const loaded = await load()
      if (!mounted.current || (isCurrent && !isCurrent())) return false
      if (!loaded.ok) {
        setError(loaded.error)
        if (loaded.code === "scope") {
          deniedWorkspace.current = workspaceId
          setResult(loaded); current.current = loaded
        }
        return false
      }
      if (loaded.value.workspaceId !== workspaceId) {
        setError("Workspace changed. Reload the page.")
        return false
      }
      deniedWorkspace.current = null
      setResult(loaded); current.current = loaded
      setError(null); setSaved(false)
      return true
    } catch {
      setError("Unable to refresh. Try again.")
      return false
    }
  }, [load, workspaceId, mounted])
  const send = useCallback(
    async (
      batch: ParticleBatch,
      direction?: ParticleHistoryDirection,
      optimisticPlacement = false
    ) => {
      if (inFlight.current || !canEdit) return null
      const request = retryTransport.current?.id === batch.id ? { ok: true as const, value: retryTransport.current }
        : prepareNoteParticleTransport(batch, current.current.ok ? current.current.value : null)
      const nativePlacement = request.ok && "notePlacement" in request.value
      const groupMove = Boolean(batch.boardMoves?.length)
      const scopedPlacement = nativePlacement || groupMove
      const currentScope = scopedPlacement ? capture() : () => true
      if (!currentScope()) return null
      inFlight.current = true
      setPending(true)
      setError(null)
      setSaved(false)
      const retrying = retryBatch.current?.id === batch.id
      const noticeId = `particle-placement:${batch.workspaceId}:${batch.id}`
      retryBatch.current = batch
      retryDirection.current = direction
      retryOptimistic.current = optimisticPlacement
      try {
        if (!request.ok) { retryBatch.current = null; setError(request.error); return null }
        retryTransport.current = request.value
        if (optimisticPlacement && !scopedPlacement && current.current.ok) {
          const projection = await applyParticleBatch(
            current.current.value,
            batch,
            new Date().toISOString()
          )
          if (!projection.ok) {
            retryBatch.current = null
            setError(projection.error)
            return null
          }
          setOptimistic(projection.value.graph)
        }
        const committed = await transport(request.value)
        if (!currentScope()) return null
        if (!committed.ok) {
          if (committed.code !== "unavailable" && !("notePlacement" in request.value && committed.code === "scope") && !("formPlacement" in request.value && retrying && committed.code === "scope")) retryBatch.current = null
          if (nativePlacement && committed.code === "scope") {
            const denied = { ok: false as const, code: "scope" as const, error: committed.error }
            deniedWorkspace.current = workspaceId; setResult(denied); current.current = denied; select(null)
          }
          if (committed.code === "conflict" && batch.operations.every(op => op.kind === "move_particles" && op.mode === "manual")) {
            if (await loadCurrentGraph(currentScope)) toast.error("The canvas changed. Drag again from the updated position.")
            return null
          }
          setError(committed.error)
          if (optimisticPlacement)
            toast.error("Placement was not saved", {
              id: noticeId,
              description: committed.error,
            })
          return null
        }
        if (groupMove && committed.value.graph.workspaceId !== workspaceId) {
          retryBatch.current = null
          setError("Workspace changed. Reload the page.")
          return null
        }
        if ("notePlacement" in request.value && request.value.notePlacement.action === "unplace_note_source")
          window.dispatchEvent(new CustomEvent(NOTE_PLACEMENT_REMOVED_EVENT, { detail: { organizationId: batch.workspaceId, placementId: request.value.notePlacement.placementId } }))
        if (nativePlacement) deniedWorkspace.current = null
        history.committed(batch, committed.value, direction)
        setResult({ ok: true, value: committed.value.graph })
        current.current = { ok: true, value: committed.value.graph }
        if (groupMove && committed.value.boardPlacements?.length)
          placementScope.current.onBoardPlacements?.(committed.value.boardPlacements)
        retryBatch.current = null
        setSaved(true)
        if (
          batch.operations.some(
            (operation) =>
              operation.kind === "put_particle" &&
              getParticleNotes(operation.particle)?.kind === "workspace"
          )
        )
          notifyNotesChanged()
        if (optimisticPlacement && retrying)
          toast.success("Placement saved", { id: noticeId })
        return committed.value
      } catch {
        if (!currentScope()) return null
        setError("Save interrupted. Retry to confirm your changes.")
        if (optimisticPlacement)
          toast.error("Placement was not saved", {
            id: noticeId,
            description: "Save interrupted. Retry to confirm your changes.",
          })
        return null
      } finally {
        if (currentScope()) {
          inFlight.current = false
          setOptimistic(null)
          setPending(false)
        }
      }
    },
    [canEdit, transport, history, select, workspaceId, loadCurrentGraph, capture, placementScope]
  )

  const travel = useCallback(
    async (direction: ParticleHistoryDirection) => {
      const snapshot = current.current
      if (!snapshot.ok || !canEdit || inFlight.current || retryBatch.current)
        return false
      const batch = history.prepare(
        direction,
        snapshot.value,
        crypto.randomUUID()
      )
      return batch ? Boolean(await send(batch, direction)) : false
    },
    [canEdit, history, send]
  )

  const commit = useCallback(
    (
      operations: ParticleOperation[],
      options: { optimistic?: boolean; exactRevision?: number } = {}
    ) => {
      const snapshot = current.current
      if (
        !snapshot.ok ||
        snapshot.value.workspaceId !== workspaceId ||
        (options.exactRevision !== undefined && snapshot.value.revision !== options.exactRevision) ||
        retryBatch.current ||
        !canEdit
      )
        return Promise.resolve(false)
      return send(
        {
          id: crypto.randomUUID(),
          workspaceId,
          baseRevision: snapshot.value.revision,
          requireExactRevision: options.exactRevision !== undefined,
          operations,
        },
        undefined,
        options.optimistic === true
      ).then(Boolean)
    },
    [canEdit, send, workspaceId]
  )

  const commitBatch = useCallback(
    async (batch: ParticleBatch) => {
      const snapshot = current.current
      if (
        !snapshot.ok ||
        !canEdit ||
        retryBatch.current ||
        inFlight.current ||
        batch.workspaceId !== workspaceId ||
        snapshot.value.workspaceId !== workspaceId ||
        !batch.requireExactRevision ||
        batch.baseRevision !== snapshot.value.revision
      )
        return null
      return send(batch)
    },
    [canEdit, send, workspaceId]
  )

  const applyResearch = useParticleResearch({
    researchTransport, canEdit, workspaceId, current, inFlight, retryBatch,
    history, setPending, setError, setSaved, setResult,
  })

  const edit = useCallback(
    async (particle: Particle, options: { optimistic?: boolean } = {}) => {
      let operation: ParticleOperation
      try {
        operation = particle.type === "objective"
          ? { kind: "put_particle", expectedRevision: particle.revision, particle }
          : registeredParticleWrite(particle, particle.revision)
      } catch {
        setError("Check the Particle fields before saving.")
        return false
      }
      return commit([operation], options)
    },
    [commit]
  )
  const readCreationState = useCallback(() => ({ snapshot: current.current, retry: retryBatch.current }), [])
  const add = useParticleAdd({ workspaceId, readState: readCreationState, send, commit, select, setError })
  // A placement receipt already contains the server's audience-filtered graph.
  const acceptPlacementGraph = useCallback((next: ParticleGraph) => {
    const previous = current.current
    if (!matches() || inFlight.current || retryBatch.current || deniedWorkspace.current || !previous.ok ||
        next.workspaceId !== workspaceId || previous.value.workspaceId !== workspaceId) return false
    if (previous.value.revision < next.revision) {
      const confirmed = { ok: true as const, value: next }
      current.current = confirmed
      setResult(confirmed)
    }
    return true
  }, [workspaceId, matches])
  // A source save only refreshes its projection. It must never replay a queued
  // board mutation or discard the operation needed to reconcile that mutation.
  const refresh = useCallback(async () => {
    if (inFlight.current || retryBatch.current) return false
    inFlight.current = true; setPending(true)
    try { return await loadCurrentGraph() }
    finally { inFlight.current = false; setPending(false) }
  }, [loadCurrentGraph])
  useEffect(() => { if (refreshOnMount) void refresh() }, [refreshOnMount, refresh])
  const retry = useCallback(async () => {
    if (retryBatch.current)
      return send(retryBatch.current, retryDirection.current, retryOptimistic.current).then(Boolean)
    return refresh()
  }, [send, refresh])
  const hasUnconfirmedWrite = Boolean(retryBatch.current)
  const getCurrentGraph = useCallback(() => (current.current.ok ? current.current.value : null), [])
  return useMemo(
    () => ({
      graph,
      error: result.ok ? error : result.error,
      pending,
      saved,
      sourceRevision,
      selectedId,
      select,
      selectionRequest,
      edit,
      add,
      commit,
      getCurrentGraph,
      commitBatch, applyResearch,
      travel,
      undoLabel: historyState.undoLabel,
      redoLabel: historyState.redoLabel,
      retry, refresh, acceptPlacementGraph, hasUnconfirmedWrite,
      canEditParticles: canEdit && result.ok && result.value.workspaceId === workspaceId,
      editable: canEdit && result.ok && !pending && !error,
    }),
    [
      result,
      graph,
      error,
      pending,
      saved,
      sourceRevision,
      selectedId,
      select,
      selectionRequest,
      edit,
      add,
      commit,
      getCurrentGraph,
      commitBatch, applyResearch,
      travel,
      historyState.undoLabel,
      historyState.redoLabel,
      workspaceId,
      retry, refresh, acceptPlacementGraph, hasUnconfirmedWrite,
      canEdit,
    ]
  )
}

export type ParticleSession = ReturnType<typeof useParticleSession>

/** Keep placement creation and exact-operation retries together. */
function useParticleAdd({ workspaceId, readState, send, commit, select, setError }: {
  workspaceId: string; readState: () => { snapshot: ParticleResult<ParticleGraph>; retry: ParticleBatch | null }
  send: (batch: ParticleBatch, direction?: ParticleHistoryDirection, optimistic?: boolean) => Promise<ParticleCommit | null>
  commit: (operations: ParticleOperation[], options?: { optimistic?: boolean }) => Promise<boolean>
  select: (id: string | null) => void; setError: Dispatch<SetStateAction<string | null>>
}) {
  return useCallback(
    async (
      type: ParticleType,
      title: string,
      position: ParticlePosition,
      prepared?: Particle,
      options: { inspect?: boolean; optimistic?: boolean; positionMode?: Particle["positionMode"] } = {}
    ) => {
      const { snapshot, retry } = readState()
      if (!snapshot.ok) return false
      if (
        prepared &&
        (prepared.workspaceId !== workspaceId || prepared.type !== type)
      )
        return false
      const existing = prepared && snapshot.value.particles.find((item) => item.id === prepared.id)
      const conflict = particleCreationConflict(prepared, existing, retry)
      if (conflict) {
        setError(conflict)
        return false
      }
      if (existing) return true
      if (
        prepared &&
        retry?.operations.some(
          (operation) =>
            operation.kind === "put_particle" &&
            operation.particle.id === prepared.id
        )
      ) {
        const receipt = await send(
          retry,
          undefined,
          options.optimistic !== false
        )
        if (receipt && options.inspect !== false) select(prepared.id)
        return Boolean(receipt)
      }
      const particle = {
        ...(prepared ??
          createParticle(type, {
            id: crypto.randomUUID(),
            workspaceId,
            title,
            now: new Date().toISOString(),
          })),
        position,
        positionMode: options.positionMode ?? "manual",
      }
      const operations: ParticleOperation[] = []
      try {
        operations.push(particle.type === "objective" && particle.canvasHidden && !particle.canvasPinned
          ? { kind: "put_particle", expectedRevision: null, particle }
          : registeredParticleWrite(particle, null))
      } catch {
        setError("Check the Particle fields before adding it.")
        return false
      }
      if (type === "objective" && snapshot.value.rootId === null)
        operations.push({ kind: "set_root", id: particle.id, expectedId: null })
      const applied = await commit(operations, {
        optimistic: options.optimistic !== false,
      })
      if (applied && options.inspect !== false) select(particle.id)
      return applied
    },
    [commit, workspaceId, select, send, readState, setError]
  )
}
