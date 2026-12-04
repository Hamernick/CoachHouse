"use client"

import { useTheme } from "next-themes"
import DeviceDesktopIcon from "lucide-react/dist/esm/icons/monitor"
import MoonIcon from "lucide-react/dist/esm/icons/moon"
import SunIcon from "lucide-react/dist/esm/icons/sun"
import { Button } from "@/components/ui/button"
import * as React from "react"

const ORDER: Array<"system" | "light" | "dark"> = ["system", "light", "dark"]

export function ThemeToggle({ inMenu = false }: { inMenu?: boolean }) {
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = React.useState(false)
  React.useEffect(() => setMounted(true), [])

  const current = mounted && (theme === "light" || theme === "dark") ? theme : "system"
  const idx = ORDER.indexOf(current)
  const next = ORDER[(idx + 1) % ORDER.length]
  const Icon = current === "dark" ? MoonIcon : current === "light" ? SunIcon : DeviceDesktopIcon

  return (
    <Button type="button" variant="ghost" size={inMenu ? "default" : "icon"}
      role={inMenu ? "menuitem" : undefined}
      className={inMenu ? "h-auto w-full justify-start gap-2 rounded-md px-2 py-2 text-left" : undefined}
      onClick={() => setTheme(next)} aria-label={mounted ? `Theme: ${current}` : "Theme"}>
      <Icon className="size-4" aria-hidden />
      {inMenu && <>Theme<span className="ml-auto text-xs text-muted-foreground capitalize">{current}</span></>}
    </Button>
  )
}
