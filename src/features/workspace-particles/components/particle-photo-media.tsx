import type { ComponentProps } from "react"

type PhotoMediaProps = Pick<ComponentProps<"img">,
  "className" | "width" | "height" | "draggable" | "onLoad" | "onError"
> & { src: string; alt: string }

export function ParticlePhotoMedia({ alt, ...props }: PhotoMediaProps) {
  // Private photo URLs are already authorized and load directly in the browser.
  // eslint-disable-next-line @next/next/no-img-element
  return <img {...props} alt={alt} loading="lazy" decoding="async" />
}
