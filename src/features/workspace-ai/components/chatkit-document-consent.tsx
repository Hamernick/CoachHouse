"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { prepareWorkspaceConversationTurn } from "../conversation-actions"
import { quoteWorkspaceResearch } from "../research-actions"
import type { NewObjectiveTarget } from "../research-types"
import type { DocumentEmbeddingDisclosure } from "../lib/document-embedding-policy"
import { ResearchEmbeddingDisclosure } from "./research-embedding-disclosure"

export type DocumentProcessingApproval = { tariffVersion: string; maximumCredits: number; parent: string | null }

export function ChatKitDocumentConsent({ target, parent, approved, onApprove }: {
  target: NewObjectiveTarget; parent: string | null; approved: boolean
  onApprove: (approval: DocumentProcessingApproval) => void
}) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState("")
  const [terms, setTerms] = useState<(DocumentProcessingApproval & { embedding: DocumentEmbeddingDisclosure }) | null>(null)
  useEffect(() => {
    if (!open) return
    let current = true
    async function load() {
      const next = parent ? await prepareWorkspaceConversationTurn(target, parent) : { target }
      if (!next.target) throw new Error()
      const quote = await quoteWorkspaceResearch(next.target)
      if (!("embedding" in quote) || !quote.embedding) throw new Error()
      if (current) setTerms({ embedding: quote.embedding, tariffVersion: quote.tariffVersion, maximumCredits: quote.maximumCredits, parent })
    }
    void load().catch(() => { if (current) setError("Document processing terms could not be loaded.") })
    return () => { current = false }
  }, [open, parent, target])
  if (!open) return <Button type="button" variant="link" onClick={() => setOpen(true)}>Review document processing agreement</Button>
  if (error) return <div role="alert">{error} <Button type="button" variant="link" onClick={() => { setError(""); setOpen(false) }}>Retry</Button></div>
  if (!terms) return <p role="status">Loading document processing terms…</p>
  return <div className="space-y-1 p-2">
    <ResearchEmbeddingDisclosure embedding={terms.embedding} />
    <Button type="button" variant="outline" disabled={approved} onClick={() => onApprove({ parent, maximumCredits: terms.maximumCredits, tariffVersion: terms.tariffVersion })}>
      {approved ? "Document processing approved" : "Approve document processing"}
    </Button>
  </div>
}
