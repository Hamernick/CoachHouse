"use client"

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useStoreApi } from "@xyflow/react"

const REACT_FLOW_TYPES_WARNING_CODE = "002"

export type WorkspaceReactFlowErrorHandler = (
  errorCode: string,
  message: string
) => void

export function WorkspaceReactFlowErrorBootstrap({
  onError,
  frame,
  children,
}: {
  onError: WorkspaceReactFlowErrorHandler
  /** A positioned frame. Pass null until its ref is assigned. */
  frame?: HTMLElement | null
  children: (onError: WorkspaceReactFlowErrorHandler) => ReactNode
}) {
  const store = useStoreApi()
  const onErrorRef = useRef(onError)
  const [readyFrame, setReadyFrame] = useState<HTMLElement | null | undefined>(null)

  useEffect(() => {
    onErrorRef.current = onError
  }, [onError])

  const handleReactFlowError = useMemo<WorkspaceReactFlowErrorHandler>(
    () => (errorCode, message) => {
      if (errorCode === REACT_FLOW_TYPES_WARNING_CODE) return
      onErrorRef.current(errorCode, message)
    },
    []
  )

  // Install error handling before the shared React Flow subtree mounts.
  useLayoutEffect(() => {
    if (store.getState().onError !== handleReactFlowError) {
      store.setState({ onError: handleReactFlowError })
    }
    if (frame === null) return

    const markReady = () => {
      if (frame && (!frame.clientWidth || !frame.clientHeight)) return false
      setReadyFrame(frame)
      return true
    }
    if (markReady() || !frame) return

    const observer = new ResizeObserver(() => {
      if (markReady()) observer.disconnect()
    })
    observer.observe(frame)
    return () => observer.disconnect()
  }, [frame, handleReactFlowError, store])

  if (readyFrame === null || readyFrame !== frame) return null

  // Keep the initialized graph and its camera when an outer layout briefly
  // collapses. The frame itself still determines the visible canvas bounds.
  return frame
    ? <div className="absolute inset-0 min-h-px min-w-px">{children(handleReactFlowError)}</div>
    : <>{children(handleReactFlowError)}</>
}
