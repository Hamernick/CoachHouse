import { prepareCoreDocumentProfileSave } from "@/lib/roadmap/core-document-publication"
import { organizationProfileEditSchema } from "../validation"
import type { OrgProfile, OrgProfileErrors } from "../types"

export function applyOrgProfileUpdates(
  previousProfile: OrgProfile,
  updates: Partial<OrgProfile>,
): OrgProfile {
  const nextProfile: OrgProfile = { ...previousProfile }
  const mutable = nextProfile as Record<keyof OrgProfile, OrgProfile[keyof OrgProfile]>
  const keys = Object.keys(updates) as Array<keyof OrgProfile>

  for (const key of keys) {
    const value = updates[key]
    if (typeof value === "boolean") {
      mutable[key] = value
    } else if (Array.isArray(value)) {
      mutable[key] = value
    } else {
      mutable[key] = (value ?? "") as OrgProfile[typeof key]
    }
  }

  return nextProfile
}

export function clearOrgProfileErrors(
  previousErrors: OrgProfileErrors,
  updates: Partial<OrgProfile>,
): OrgProfileErrors {
  const nextErrors = { ...previousErrors }
  const keys = Object.keys(updates) as Array<keyof OrgProfile>

  for (const key of keys) {
    nextErrors[key] = ""
  }

  return nextErrors
}

export function mapOrgProfileFieldErrors(
  fieldErrors: Record<string, string[] | undefined>,
): OrgProfileErrors {
  const nextErrors: OrgProfileErrors = {}
  for (const [key, value] of Object.entries(fieldErrors)) {
    if (value && value.length > 0) {
      nextErrors[key] = value[0] as string
    }
  }
  return nextErrors
}

export function prepareOrgProfileSave(company: OrgProfile, saved: OrgProfile) {
  const payload = prepareCoreDocumentProfileSave(company, saved)
  delete payload.coreDocumentsUnavailable
  for (const key of Object.keys(payload) as Array<keyof typeof payload>) {
    if (["expectedOrganizationId", "expectedProfileRevision", "coreDocumentPublication", "narrativeRevisions"].includes(key)) continue
    if (JSON.stringify(company[key as keyof OrgProfile]) === JSON.stringify(saved[key as keyof OrgProfile])) delete payload[key]
  }
  if (JSON.stringify(company.brandIdentity) === JSON.stringify(saved.brandIdentity)) delete payload.brandIdentity
  return payload
}

export function acknowledgeOrgProfileSave(company: OrgProfile, result: {
  profileRevision?: string
  brandIdentity?: OrgProfile["brandIdentity"]
  narrativeRevisions?: OrgProfile["narrativeRevisions"]
  coreDocumentPublication?: OrgProfile["coreDocumentPublication"]
}): OrgProfile {
  return { ...company,
    ...(result.profileRevision ? { expectedProfileRevision: result.profileRevision } : {}),
    ...(result.brandIdentity ? { brandIdentity: result.brandIdentity } : {}),
    ...(result.narrativeRevisions ? { narrativeRevisions: result.narrativeRevisions } : {}),
    ...(result.coreDocumentPublication ? { coreDocumentPublication: result.coreDocumentPublication } : {}),
  }
}

export function validateOrgProfileEdit(company: OrgProfile, saved: OrgProfile) {
  const payload = prepareOrgProfileSave(company, saved)
  const formationTouched = Object.hasOwn(payload, "formationStatus") || Object.hasOwn(payload, "ein")
  return organizationProfileEditSchema.safeParse({
    ...payload,
    ...(formationTouched ? { formationStatus: company.formationStatus, ein: company.ein } : {}),
  })
}
