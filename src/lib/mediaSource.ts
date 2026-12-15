import { nextTick } from 'vue'

type MediaElementLike = Pick<HTMLMediaElement,
  'currentTime' | 'paused' | 'ended' | 'play' | 'addEventListener' | 'removeEventListener'>

const pendingRestores = new WeakMap<object, () => void>()

/** Forgets a position that is still waiting to be restored on this element. */
export function cancelPendingRestore (element: MediaElementLike | null | undefined): void {
  if (!element) {
    return
  }
  pendingRestores.get(element)?.()
}

/**
 * Changes the source of a playing `<audio>` / `<video>` element without
 * losing the listener's place. `change` updates whatever the element's `src`
 * is bound to; once the new source has loaded its metadata, the previous
 * position is restored and playback resumes if it was running. If the new
 * source fails to load, nothing is restored.
 */
export async function keepPositionAcrossSourceChange (
  element: MediaElementLike | null | undefined,
  change: () => void,
): Promise<void> {
  if (!element) {
    change()
    return
  }

  cancelPendingRestore(element)

  const position = element.currentTime
  const wasPlaying = !element.paused && !element.ended

  const cancel = () => {
    element.removeEventListener('loadedmetadata', restore)
    element.removeEventListener('error', cancel)
    pendingRestores.delete(element)
  }

  function restore () {
    cancel()
    if (position > 0) {
      element!.currentTime = position
    }
    if (wasPlaying) {
      void element!.play().catch(() => {
        // Autoplay refused after the reload: the listener presses play
      })
    }
  }

  // The element drops its state as soon as the bound src changes, so the
  // listeners must be in place before the DOM is patched.
  element.addEventListener('loadedmetadata', restore)
  element.addEventListener('error', cancel)
  pendingRestores.set(element, cancel)

  change()
  await nextTick()
}
