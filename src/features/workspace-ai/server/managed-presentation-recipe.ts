import "server-only"

// The application writes OOXML from the authorized document. The recipe grants no agent tools.
export const managedPresentationRecipe = {
  template: "managed-document-presentation",
  templateVersion: 2,
  execution: "application",
  grantedAgentTools: [],
  packager: {
    name: "jszip", version: "3.10.2", license: "MIT",
    licenseSha256: "566c953c6090b1218ca6217dd7359d45dde46581968586dc607d59a78af6a9c4",
    integrity: "sha512-3l+rb15IOWtUhU0H5MFqES/T6Kh7abYwjosBey/vD6hDt8zoEffkSC5Ws5SGtgVw3gBx2NEbhTeSW1+kWkpyTQ==",
  },
  renderer: {
    name: "pptxgenjs",
    version: "4.0.1",
    license: "MIT",
    licenseSha256: "7a2bfe96150786ed1908b8e63f98ebab88875c1e79e28faff6649e0f11f77e52",
    integrity: "sha512-TeJISr8wouAuXw4C1F/mC33xbZs/FuEG6nH9FG1Zj+nuPcGMP5YRHl6X+j3HSUnS1f3at6k75ZZXPMZlA5Lj9A==",
  },
} as const

export function managedPresentationRendererEnabled() {
  const selection = process.env.WORKSPACE_AI_PPTX_RENDERER
  const { name, version } = managedPresentationRecipe.renderer
  // Existing deployments use the pinned renderer. "off" or an unrecognized
  // package/version closes this exporter before a module is loaded.
  return selection === undefined || selection === `${name}@${version}`
}
