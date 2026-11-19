import type { CommandsOption } from "@openai/chatkit-react"
import { filterParticlePresets, PARTICLE_PRESETS } from "./particle-presets"

export function particleChatCommands(onBrowse: (query: string) => void): CommandsOption {
  const aliases = ["commands", "particles"]
  return {
    enabled: true,
    async onSearch(query) {
      const term = query.trim().replace(/^\//, "").toLowerCase()
      return [
        ...aliases.filter(alias => alias.startsWith(term)).map(id => ({ id, label: "/" + id })),
        ...filterParticlePresets(term)
          .toSorted((a, b) => Number(b.type === "objective") - Number(a.type === "objective"))
          .map(preset => ({ id: preset.id, label: preset.label, description: preset.hint })),
      ]
    },
    async onSelect({ id }) {
      if (aliases.includes(id)) onBrowse("")
      else {
        const preset = PARTICLE_PRESETS.find(item => item.id === id)
        if (preset) onBrowse(preset.label)
      }
    },
  }
}
