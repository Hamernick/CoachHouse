"use client"

import { useMemo } from "react"
import PlusIcon from "lucide-react/dist/esm/icons/plus"
import { Empty } from "@/components/ui/empty"
import { ParticleButton } from "@/components/ui/particle-ui"
import { createFormSnapshot, publishedFormDefinitionSchema, type FormDefinition } from "@/features/organization-forms"
import { OrganizationFormPreview } from "@/features/organization-forms/client"
import { useParticleSurface } from "./particle-surface"

export function ParticleFormPreview({ definition, description, onBuild, readOnly }: {
  readOnly?: boolean
  definition: FormDefinition
  description?: string
  onBuild?: () => void
}) {
  const surface = useParticleSurface()
  const snapshot = useMemo(() => {
    const parsed = publishedFormDefinitionSchema.safeParse(definition)
    return parsed.success ? createFormSnapshot(parsed.data) : null
  }, [definition])
  const empty = definition.questions.length === 0

  const editAction = onBuild && (
    <ParticleButton type="button" color="primary" size="md" className="nodrag nopan rounded-full [@media(pointer:coarse)]:min-h-11" onClick={onBuild}>
      {empty && <PlusIcon aria-hidden className="size-4" />}{empty ? "Build form" : "Continue editing"}
    </ParticleButton>
  )
  return (
    <div {...surface()} className="flex min-w-0 flex-col gap-2">
      {description?.trim() && <p className="line-clamp-3 whitespace-pre-line break-words text-sm text-muted-foreground">{description}</p>}
      {snapshot ? (
        <OrganizationFormPreview key={JSON.stringify(snapshot)} snapshot={snapshot} compact readOnly={readOnly} />
      ) : empty ? (
        <Empty variant="subtle" size="sm" className="h-auto gap-2 rounded-xl px-3 py-5 shadow-none"
          title="No questions yet" description={onBuild ? "Add a question to preview this form." : undefined} actions={editAction} />
      ) : (
        <div className="grid justify-items-start gap-3 py-1">
          <p className="text-base font-medium leading-snug">Finish your questions</p>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            {definition.questions.slice(0, 3).map((question, index) => <li key={question.id} className="break-words">{question.label.trim() || `Question ${index + 1}`}</li>)}
          </ol>
          {editAction}
        </div>
      )}
    </div>
  )
}
