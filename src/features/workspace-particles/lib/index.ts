export {
  particleSchema,
  particleDataSchemas,
  particleConnectionSchema,
  particleGraphSchema,
} from "./particle-schema"
export {
  particleBatchSchema,
  particleOperationSchema,
} from "./operation-schema"
export {
  particleRegistry,
  getParticleCapabilities,
  bindParticleSource,
  bindParticleFormSource,
  getParticleCapabilityCatalog,
  createParticle,
  getParticleHandles,
  getParticleProgress,
} from "./particle-registry"
export {
  emptyParticleGraph,
  readParticleGraph,
  validateParticleGraph,
  preserveParticleGraphJson,
  isParticleHierarchyEdge,
} from "./graph-validation"
export {
  applyParticleBatch,
  applyPreparedParticleBatch,
  prepareParticleBatch,
  isDecisionBranchActive,
} from "./graph-operations"
export {
  selectParticle,
  marqueeParticles,
  moveParticleSelection,
} from "./selection"
export type { ParticleBounds } from "./selection"
export {
  layoutParticleGraph,
  particleLayoutBatch,
  particleMeasurementKey,
} from "./graph-layout"
export type {
  ParticleLayout,
  ParticleMeasurement,
  ParticleLayoutRunner,
} from "./graph-layout"
export { createParticleLayoutCoordinator } from "./layout-coordinator"
export {
  roundedParticleRoute,
  segmentCrossesParticle,
} from "./orthogonal-routing"

export {
  PARTICLE_DRAG_MIME,
  particleDragSchema,
  readParticleDrag,
  placeParticle,
  visibleParticleConnections,
  workspaceToolIdSchema,
  type WorkspaceToolId,
  type ParticleDrag,
} from "./particle-placement"
export {
  getParticleNotes,
  moduleNotesParticle,
  workspaceNoteDocuments,
  noteDocumentSchema,
  type NoteDocument,
} from "./particle-notes"
export { workspaceParticleCalendarEvents, particleCalendarChanged, particleCalendarEventsInRange } from "./particle-event-calendar"
export { publicParticleContentSchema, projectParticlePublicContent, canManageParticlePublication, type PublicParticleContent } from "./particle-public-content"
export {
  isPersonPlacement,
  personPlacements,
  planPersonPlacements,
  planPersonPlacementChanges,
  planLocalPersonPlacementRecovery,
  type PersonPlacement,
} from "./person-placement"

export { formParticleBatchSchema } from "./particle-command"
export { noteParticleBatchSchema } from "./particle-command"
export * from "./note-placement"
export { workspaceFormSourceContract } from "./particle-capability-contract"

export { describeCanvasParticleKind, getCanvasParticleCatalog } from "./canvas-particle-catalog"
export {
  canvasParticleBodiesForKind, documentParticleKind, graphParticleKind,
  isCanvasParticleKind, type CanvasParticleKind, type ParticleBody,
} from "./canvas-particle-kinds"
export { prepareParticleContentMutation, readParticleContent } from "./particle-content-operations"
export { preparePlacedParticleSourceCommand } from "./particle-content-contract"
