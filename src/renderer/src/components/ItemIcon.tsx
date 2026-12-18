import { useState } from 'react'
import { useI18n } from '../i18n'

export function ItemIcon({
  src,
  className,
  alt = '',
}: {
  src: string | undefined
  className: string
  alt?: string
}): React.JSX.Element {
  const { t } = useI18n()
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  if (!src || failedSrc === src) {
    return (
      <span
        className={`${className} icon-placeholder`}
        role="img"
        aria-label={alt || t.noImage}
      >
        ?
      </span>
    )
  }
  return <img className={className} src={src} alt={alt} onError={() => setFailedSrc(src)} />
}
