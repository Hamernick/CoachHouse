import type { CommandsOption } from "@openai/chatkit-react"
import { filterParticlePresets, PARTICLE_PRESETS } from "./particle-presets"

const createKinds = ["objective", "activity", "resource"] as const
export type ManualParticleKind = typeof createKinds[number]

export function particleChatCommands(onBrowse: (query: string) => void, onCreate?: (kind: ManualParticleKind) => void): CommandsOption {
  const aliases = ["commands", "particles"]
  return {
    enabled: true,
    async onSearch(query) {
      const term = query.trim().replace(/^\//, "").toLowerCase()
      return [
        ...aliases.filter(alias => alias.startsWith(term)).map(id => ({ id, label: "/" + id })),
        ...(onCreate ? createKinds.filter(kind => ("create " + kind).startsWith(term))
          .map(kind => ({ id: "create:" + kind, label: "Create " + kind })) : []),
        ...(onCreate && /^create(?:\s|$)/.test(term) ? [] : filterParticlePresets(term))
          .toSorted((a, b) => Number(b.type === "objective") - Number(a.type === "objective"))
          .map(preset => ({ id: preset.id, label: preset.label, description: preset.hint })),
      ]
    },
    async onSelect({ id }) {
      const kind = createKinds.find(item => id === "create:" + item)
      if (kind && onCreate) onCreate(kind)
      else if (aliases.includes(id)) onBrowse("")
      else {
        const preset = PARTICLE_PRESETS.find(item => item.id === id)
        if (preset) onBrowse(preset.label)
      }
    },
  }
}
