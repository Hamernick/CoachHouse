import { useRef, useState, type DragEvent } from "react"

import { toast } from "@/lib/toast"

export function useDocumentFilesDrop(onFiles?: (files: File[]) => void) {
  const [dragging, setDragging] = useState(false)
  const depth = useRef(0)

  function captureFiles(event: DragEvent<HTMLElement>) {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return false
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = onFiles ? "copy" : "none"
    return true
  }

  function reset() {
    depth.current = 0
    setDragging(false)
  }

  return {
    dragging: dragging && Boolean(onFiles),
    handlers: {
      onDragEnter(event: DragEvent<HTMLElement>) {
        if (!captureFiles(event) || !onFiles) return
        depth.current += 1
        setDragging(true)
      },
      onDragOver(event: DragEvent<HTMLElement>) {
        captureFiles(event)
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (!captureFiles(event)) return
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setDragging(false)
      },
      onDrop(event: DragEvent<HTMLElement>) {
        if (!captureFiles(event)) return
        reset()
        if (!onFiles) return
        const files = Array.from(event.dataTransfer.files)
        if (files.length) onFiles(files)
      },
    },
  }
}

export function useDocumentSlotDrop(onFile?: (file: File) => void) {
  return useDocumentFilesDrop(onFile ? files => {
    if (files.length === 1) onFile(files[0])
    else toast.error("Drop one file into this document slot.")
  } : undefined)
}
