"use client"

import { createContext } from "react"
import type { DocumentLibraryScope } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-document-library-read"

export const DataViewCanvasContext = createContext<string | undefined>(undefined)
export const DataViewFileLibraryScopeContext = createContext<DocumentLibraryScope | undefined>(undefined)
