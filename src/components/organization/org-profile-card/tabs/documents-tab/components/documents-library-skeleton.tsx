import { Skeleton } from "@/components/ui/skeleton"

export function DocumentsLibrarySkeleton({ list = false }: { list?: boolean }) {
  return (
    <div role="status" aria-label="Loading files" className="@container/files-loading p-2">
      <div aria-hidden className={list ? "space-y-2" : "grid grid-cols-2 gap-4 @[38rem]/files-loading:grid-cols-3"}>
        {[0, 1, 2, 3, 4, 5].map(index => (
          <div key={index} className={list ? "flex items-center gap-3 py-2" : "space-y-2"}>
            <Skeleton className={list ? "size-9 rounded-md motion-reduce:animate-none" : "aspect-[7/5] rounded-2xl motion-reduce:animate-none"} />
            <Skeleton className={list ? "h-3 w-32 motion-reduce:animate-none" : "mx-auto h-3 w-3/5 motion-reduce:animate-none"} />
          </div>
        ))}
      </div>
    </div>
  )
}
