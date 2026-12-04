"use client"

import { useEffect, useState } from "react"
import { CreatePersonDialog } from "@/components/people/create-person-dialog"
import { PersonPopoverHeader } from "@/components/people/person-popover"
import type { OrgPersonWithImage } from "@/components/people/supporters-showcase"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { createSupabaseBrowserClient } from "@/lib/supabase/client"
import type { WorkspaceAccessPerson } from "./workspace-board-team-access"
import { findWorkspaceTeamContact } from "./workspace-board-team-access"

type MemberProfile = {
  full_name: string | null
  avatar_url: string | null
  headline: string | null
  company: string | null
  contact: string | null
  about: string | null
}

function MemberProfileSheet({
  person,
  onClose,
}: {
  person: WorkspaceAccessPerson
  onClose: () => void
}) {
  const [profile, setProfile] = useState<MemberProfile | null>(null)
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">(
    "loading"
  )
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const { data, error } = await createSupabaseBrowserClient()
          .from("profiles")
          .select("full_name, avatar_url, headline, company, contact, about")
          .eq("id", person.id)
          .abortSignal(controller.signal)
          .maybeSingle()
        if (controller.signal.aborted) return
        setProfile(data)
        setStatus(error || !data ? "unavailable" : "ready")
      } catch {
        if (!controller.signal.aborted) setStatus("unavailable")
      }
    }
    void load()
    return () => controller.abort()
  }, [person.id])

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <SheetContent className="overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Member profile</SheetTitle>
          <SheetDescription className="sr-only">{person.name}</SheetDescription>
        </SheetHeader>
        <div className="space-y-5 px-6 pb-6">
          <PersonPopoverHeader
            name={profile?.full_name || person.name}
            image={profile?.avatar_url || person.avatarUrl}
            subtitle={profile?.headline || person.subtitle}
            presenceKey={`user:${person.id}`}
          />
          <dl className="space-y-4">
            {Object.entries({
              Email: person.email,
              Company: profile?.company,
              Contact: profile?.contact,
              About: profile?.about,
            }).map(
              ([label, value]) =>
                value && (
                  <div key={label}>
                    <dt className="text-muted-foreground text-xs">{label}</dt>
                    <dd className="text-sm break-words whitespace-pre-wrap">
                      {value}
                    </dd>
                  </div>
                )
            )}
          </dl>
          {status !== "ready" && (
            <p role="status" className="text-muted-foreground text-sm">
              {status === "loading"
                ? "Loading profile…"
                : "Additional profile details are unavailable."}
            </p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

export default function WorkspaceTeamProfile({
  person,
  contacts,
  canEdit,
  onClose,
}: {
  person: WorkspaceAccessPerson
  contacts: OrgPersonWithImage[]
  canEdit: boolean
  onClose: () => void
}) {
  const contact = findWorkspaceTeamContact(person, contacts)
  return contact ? (
    <CreatePersonDialog
      initial={contact}
      people={contacts}
      open
      readOnly={!canEdit}
      triggerClassName="hidden"
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    />
  ) : (
    <MemberProfileSheet key={person.id} person={person} onClose={onClose} />
  )
}
