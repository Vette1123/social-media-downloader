'use client'

import { beginDownload } from '@/lib/analytics'
import { useState } from 'react'
import { buildDownloadFilename } from '@/lib/filename'
import { useFilenameTemplate } from '@/lib/entitlements'
import { saveBlob } from '@/lib/blobSaver'
import { fetchPicture } from '@/lib/fetchPicture'
import { useT } from '@/lib/i18nStore'

/**
 * Container → file extension. Only the three a thumbnail actually arrives in;
 * anything else is served as JPEG by every CDN this talks to, which is also
 * the safe default for a file the browser will open by extension.
 */
function extensionFor(contentType: string): string {
  if (contentType.includes('png')) return 'png'
  if (contentType.includes('webp')) return 'webp'
  return 'jpg'
}

/**
 * Save the resolved result's cover image. The URL is whatever metadata
 * carried — same-origin proxy for Instagram's hotlink-gated CDN, direct CDN
 * for everyone else — and `fetchPicture` covers a CDN that only lets it be shown.
 */
export function ThumbnailButton({
  url,
  title,
}: {
  url: string
  title?: string
}) {
  const t = useT()
  const filenameTemplate = useFilenameTemplate()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const handleSave = async () => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    const transfer = beginDownload('thumbnail', { content_title: title })
    try {
      const response = await fetchPicture(url)
      if (!response.ok) {
        setFailed(true)
        transfer.failed(`HTTP ${response.status}`)
        return
      }
      const type = response.headers.get('Content-Type') ?? 'image/jpeg'
      saveBlob(
        await response.blob(),
        buildDownloadFilename({
          title,
          ext: extensionFor(type),
          template: filenameTemplate,
        }),
      )
      transfer.completed()
    } catch (error) {
      transfer.failed(error)
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  // Three states, one at a time — read in priority order rather than nested
  // in the JSX, where the middle branch is the hardest thing on the page.
  function label(): string {
    if (failed) return t('thumbnailUnavailable')
    if (busy) return t('thumbnailSaving')
    return t('thumbnailBtn')
  }

  return (
    <>
      {/* aria-disabled, not disabled: a disabled button drops keyboard focus to the
          top of the page, and `handleSave` already ignores a second press. */}
      <button
        type='button'
        onClick={() => void handleSave()}
        aria-disabled={busy}
        className='rounded-xl border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-white/70 transition-colors hover:text-white aria-disabled:cursor-not-allowed aria-disabled:opacity-50'
      >
        <span className='grid place-items-center text-center'>
          {/* Holds the resting width, so "Saving…" does not pull the row in and out. */}
          <span aria-hidden className='invisible [grid-area:1/1]'>
            {t('thumbnailBtn')}
          </span>
          <span className='[grid-area:1/1]'>{label()}</span>
        </span>
      </button>
      <span role='status' className='sr-only'>
        {failed && t('thumbnailUnavailable')}
      </span>
    </>
  )
}
