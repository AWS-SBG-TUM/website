import { useEffect, useRef, useState } from 'react'

/** The part of Cloudflare's script that we use. */
type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string
      size: 'flexible' | 'compact'
      callback: (token: string) => void
      'expired-callback': () => void
      'error-callback': () => void
    },
  ) => string
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

let loading: Promise<TurnstileApi> | undefined

/** Loads Cloudflare's script once. Tries again if it failed before. */
function loadTurnstile() {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    const fail = () => {
      loading = undefined
      script.remove()
      reject(new Error('Could not load Turnstile'))
    }
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : fail())
    script.onerror = fail
    document.head.append(script)
  })
  return loading
}

type Props = {
  /** Receives a token when the check passes, and null when it is no longer valid. */
  onToken: (token: string | null) => void
}

/**
 * Cloudflare's bot check. A token works only once, so give this component a new
 * `key` to start over after every attempt to send the form.
 */
export function Turnstile({ onToken }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<'loading' | 'shown' | 'failed'>('loading')
  const [retries, setRetries] = useState(0)

  useEffect(() => {
    let widgetId: string | undefined
    let isRemoved = false

    function fail() {
      if (isRemoved) return
      onToken(null)
      setStatus('failed')
    }

    loadTurnstile().then((turnstile) => {
      const element = container.current
      if (isRemoved || !element) return
      widgetId = turnstile.render(element, {
        sitekey: import.meta.env.VITE_TURNSTILE_SITE_KEY,
        // The flexible widget needs at least 300px, more than very small phones have.
        size: element.clientWidth < 300 ? 'compact' : 'flexible',
        callback: (token) => {
          setStatus('shown')
          onToken(token)
        },
        'expired-callback': () => onToken(null),
        'error-callback': fail,
      })
      setStatus('shown')
    }).catch(fail)

    return () => {
      isRemoved = true
      onToken(null)
      if (widgetId) window.turnstile?.remove(widgetId)
    }
  }, [onToken, retries])

  return (
    <div>
      <div ref={container} />
      {status === 'loading' && <p className="text-sm">The bot check is loading…</p>}
      {status === 'failed' && (
        <div className="grid gap-2">
          <p role="alert" className="text-sm text-red-700">
            The bot check does not work right now. Check your connection and turn off ad blockers for
            this page.
          </p>
          <button
            type="button"
            className="min-h-11 rounded border px-4"
            onClick={() => {
              setStatus('loading')
              setRetries((current) => current + 1)
            }}
          >
            Try the bot check again
          </button>
        </div>
      )}
    </div>
  )
}
