"use client"

import { Plus } from "lucide-react"
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarImage } from "@/components/ui/avatar"
import { assigneeMatches, type ParticleAssignee } from "../lib/particle-assignees"

export function ParticleAssigneeAvatars({ ids, people, maxVisible = 4 }: { ids: string[]; people: readonly ParticleAssignee[] | null; maxVisible?: number }) {
  const unique = [...new Map(ids.map(id => {
    const person = people?.find(item => assigneeMatches(item, id))
    return [person?.id ?? id, { id: person?.id ?? id, name: person?.name ?? "Unavailable teammate", avatarUrl: person?.avatarUrl }]
  })).values()]
  if (!unique.length) return <span className="flex size-7 items-center justify-center rounded-full bg-white text-muted-foreground dark:bg-muted"><Plus aria-hidden className="size-4" /></span>
  return <AvatarGroup>
    {unique.slice(0, maxVisible).map(person => {
      const parts = person.name.trim().split(/\s+/).filter(Boolean)
      const initials = person.name === "Unavailable teammate" ? "?" : (parts.length > 1 ? `${parts[0][0]}${parts.at(-1)![0]}` : parts[0]?.slice(0, 2) ?? "?").toUpperCase()
      return <Avatar presenceKey={`user:${person.id}`} key={person.id} className="border-card size-7 border-2" title={person.name}>
        {person.avatarUrl && <AvatarImage src={person.avatarUrl} alt="" />}
        <AvatarFallback className="text-[10px] font-semibold">{initials}</AvatarFallback>
        <span className="sr-only">{person.name}</span>
      </Avatar>
    })}
    {unique.length > maxVisible && <AvatarGroupCount aria-label={`${unique.length - maxVisible} more assignees`}>+{unique.length - maxVisible}</AvatarGroupCount>}
  </AvatarGroup>
}
