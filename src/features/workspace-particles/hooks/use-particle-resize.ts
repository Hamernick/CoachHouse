"use client"

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react"
import { isCanvasGraphParticle } from "../lib/canvas-particle-kinds"
import { hasParticleMembership } from "../lib/particle-membership-responsibility"
import { withParticleAssignmentBounds, particleAssignmentCardSize } from "../lib/particle-assignment-geometry"
import type { Node } from "@xyflow/react"
import type { ParticleNodeData } from "../components/particle-node"
import { particleRegistry } from "../lib/particle-registry"
import {
  particleFamilyDimensions,
  particleSizeStyle,
  resolveParticleResize,
  supportedParticleSizes,
  type ParticleSize,
} from "../lib/particle-size"
import type { useParticleSession } from "./use-particle-session"
import type { Particle } from "../types"

type Dimensions = { width: number; height: number }

export type ParticleGroupResize = {
  preview(id: string, size: ParticleSize): boolean | void
  clear(): void
  commit(id: string, size: ParticleSize): Promise<boolean> | undefined
}

type ResizeGesture = {
  particle: Particle
  start: Dimensions
  membership: boolean
  group: ParticleGroupResize | null
  projectedSize: ParticleSize | null
  accepted: boolean
}
type Input = {
  session: Pick<
    ReturnType<typeof useParticleSession>,
    "getCurrentGraph" | "editable" | "graph"
  >
  dirty: RefObject<boolean>
  blocked: boolean
  setNodes: Dispatch<SetStateAction<Node<ParticleNodeData>[]>>
  action: (id: string, action: `family_${ParticleSize}`, expectedRevision: number) => Promise<boolean>
  groupResize?: RefObject<ParticleGroupResize | null>
}

function resizeFamily(gesture: ResizeGesture, dimensions: Dimensions) {
  const { particle, start, membership } = gesture
  return resolveParticleResize(
    particleAssignmentCardSize(particle, start, membership),
    particleAssignmentCardSize(particle, dimensions, membership),
    supportedParticleSizes(particle),
    isCanvasGraphParticle(particle)
  )
}

function projectGroupResize(gesture: ResizeGesture, family: ParticleSize | null) {
  const next = family === gesture.particle.size ? null : family
  if (gesture.projectedSize === next) return gesture.accepted
  gesture.projectedSize = next
  gesture.accepted = !next || gesture.group?.preview(gesture.particle.id, next) !== false
  if (!next) gesture.group?.clear()
  return gesture.accepted
}

export function useParticleResize(input: Input) {
  const latest = useRef(input)
  latest.current = input
  const active = useRef<ResizeGesture | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setBusy(false)
    return () => {
      active.current?.group?.clear()
      active.current = null
    }
  }, [input.session.graph?.workspaceId])
  const begin = useCallback((id: string, dimensions: Dimensions) => {
    const current = latest.current
    const graph = current.session.getCurrentGraph()
    const particle = graph?.particles.find((item) => item.id === id)
    if (
      active.current ||
      current.blocked ||
      current.dirty.current ||
      !current.session.editable ||
      !particle ||
      particle.locked
    )
      return false
    active.current = {
      particle,
      start: dimensions,
      membership: hasParticleMembership(graph, id),
      group: current.groupResize?.current ?? null,
      projectedSize: null, accepted: true,
    }
    setBusy(true)
    return true
  }, [])
  const preview = useCallback((id: string, dimensions: Dimensions) => {
    const gesture = active.current
    if (!gesture || gesture.particle.id !== id) return null
    const current = latest.current
    const family = current.blocked || current.dirty.current || !current.session.editable ? null : resizeFamily(gesture, dimensions)
    if (gesture.projectedSize !== (family === gesture.particle.size ? null : family)) {
      const accepted = projectGroupResize(gesture, family)
      const target = accepted && family ? withParticleAssignmentBounds(gesture.particle,
        particleFamilyDimensions(gesture.particle, family), gesture.membership) : gesture.start
      current.setNodes(nodes => nodes.map(node => node.id === id
        ? { ...node, width: target.width, height: target.height, style: { ...node.style, width: target.width, height: target.height } } : node))
    }
    return gesture.accepted ? family : null
  }, [])
  const finish = useCallback(
    async (id: string, dimensions: Dimensions, cancel = false) => {
      const start = active.current
      if (start?.particle.id !== id) return
      const current = latest.current
      const particle = current.session
        .getCurrentGraph()
        ?.particles.find((item) => item.id === id)
      const family =
        particle &&
        !cancel &&
        particle.revision === start.particle.revision &&
        particle.workspaceId === start.particle.workspaceId &&
        !particle.locked &&
        current.session.editable &&
        !current.dirty.current &&
        !current.blocked
          ? resizeFamily(start, dimensions)
          : null
      const accepted = projectGroupResize(start, family)
      try {
        const fresh = latest.current.session
          .getCurrentGraph()
          ?.particles.find((item) => item.id === id)
        if (
          accepted && family &&
          fresh?.revision === start.particle.revision &&
          fresh.workspaceId === start.particle.workspaceId &&
          fresh.size !== family
        )
          await latest.current.action(id, `family_${family}`, start.particle.revision)
      } finally {
        if (active.current === start) {
          projectGroupResize(start, null)
          const graph = latest.current.session.getCurrentGraph()
          const saved = graph?.particles.find((item) => item.id === id)
          if (saved?.workspaceId === start.particle.workspaceId)
            latest.current.setNodes((nodes) =>
              nodes.map((node) =>
                node.id === id
                  ? {
                      ...node,
                      width: undefined,
                      height: undefined,
                      style: withParticleAssignmentBounds(saved, particleSizeStyle(
                        saved,
                        particleRegistry[saved.type].width
                      ), hasParticleMembership(graph, id)),
                      resizing: false,
                    }
                  : node
              )
            )
          active.current = null
          setBusy(false)
        }
      }
    },
    []
  )
  const isActive = useCallback((id: string) => active.current?.particle.id === id, [])
  return { begin, preview, finish, isActive, busy }
}
