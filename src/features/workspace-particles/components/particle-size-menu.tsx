"use client"

import RulerIcon from "lucide-react/dist/esm/icons/ruler"
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu"
import { PARTICLE_SIZES, type ParticleSize } from "../lib/particle-size"

const optionClass = "min-h-9 rounded-lg [@media(hover:none)]:min-h-11"

export function ParticleSizeMenu({ sizes, value, onSelect, disabled, onRestore }: {
  sizes: readonly ParticleSize[]
  value: ParticleSize | "original" | ""
  onSelect: (size: ParticleSize) => void
  disabled?: boolean
  onRestore?: () => void
}) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger
        className="min-h-9 rounded-lg px-2.5 gap-2.5 [@media(hover:none)]:min-h-11"
        disabled={disabled}
      >
        <RulerIcon aria-hidden className="text-muted-foreground size-4" />
        Size
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="nodrag nopan nowheel w-40 rounded-2xl p-1.5 shadow-none motion-reduce:animate-none">
        <DropdownMenuRadioGroup value={value} onValueChange={choice => {
          if (choice === "original") onRestore?.()
          const size = sizes.find(item => item === choice)
          if (size) onSelect(size)
        }}>
          {onRestore && <DropdownMenuRadioItem value="original" className={optionClass}>
            Original size
          </DropdownMenuRadioItem>}
          {sizes.map(size => <DropdownMenuRadioItem key={size} value={size} className={optionClass}>
            {PARTICLE_SIZES[size].label}
          </DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
