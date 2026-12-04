import { initials } from "@/components/people/org-chart-canvas/helpers"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { PersonPopover } from "@/components/people/person-popover"
import { Button } from "@/components/ui/button"
import type { ParticleSize } from "@/lib/workspace-canvas/particle-presets"
import { cn } from "@/lib/utils"

export type DashboardTeamMember = {
  id: string
  name: string
  avatar?: string | null
}

export function DashboardTeam({ members, size }: { members: DashboardTeamMember[]; size?: ParticleSize }) {
  const contacts = members.slice(0, 6)
  const twoRows = contacts.length > 3
  const narrow = size === "small"
  const medium = size === "medium"
  const horizontal = narrow || medium
  const columns = narrow ? 1 : Math.min(contacts.length, medium ? 2 : 3)

  return (
    <ul
      aria-label="Team members"
      className={cn("my-auto grid w-full shrink-0 items-start justify-items-center gap-x-2", horizontal ? "gap-y-1" : "gap-y-1.5")}
      style={{
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
      }}
    >
      {contacts.map((member) => (
        <li
          key={member.id}
          className="flex w-full min-w-0 flex-col items-center gap-0.5"
        >
          <PersonPopover
            name={member.name}
            image={member.avatar}
            presenceKey={`user:${member.id}`}
          >
            <Button
              type="button"
              variant="ghost"
              aria-label={member.name}
              className={cn("nodrag nopan h-auto w-full min-w-0 p-0", horizontal ? "justify-start gap-1.5" : "flex-col gap-0.5",
                narrow && "min-h-8 [@media(pointer:coarse)]:min-h-11", medium && "min-h-7")}
            >
              <Avatar
                presenceKey={`user:${member.id}`}
                className={cn(
                  "aspect-square h-auto w-full shadow-sm",
                  medium ? "size-7"
                    : narrow ? "size-8"
                    : twoRows ? "max-w-11"
                    : contacts.length === 1
                      ? "max-w-20"
                      : "max-w-16"
                )}
              >
                {member.avatar && (
                  <AvatarImage
                    src={member.avatar}
                    alt=""
                    draggable={false}
                    className="object-cover"
                  />
                )}
                <AvatarFallback
                  className={cn(
                    "font-medium tracking-tight",
                    medium ? "text-xs" : narrow ? "text-sm" : twoRows ? "text-lg" : "text-2xl"
                  )}
                >
                  {initials(member.name)}
                </AvatarFallback>
              </Avatar>
              <span
                title={member.name}
                className={cn(
                  "min-w-0 font-medium",
                  size ? "whitespace-normal [overflow-wrap:anywhere]" : "truncate",
                  horizontal ? "flex-1 text-left" : "w-full text-center",
                  medium ? "text-xs leading-[14px]" : twoRows || narrow ? "text-xs leading-4" : "text-sm leading-5"
                )}
              >
                {member.name}
              </span>
            </Button>
          </PersonPopover>
        </li>
      ))}
    </ul>
  )
}
