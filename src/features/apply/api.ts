import type { Application } from './schema.ts'

/** Asks the database whether a round is open. Visitors can only see the open one. */
export async function fetchIsOpen(): Promise<boolean> {
  const url = new URL('/rest/v1/application_rounds?select=id', import.meta.env.VITE_SUPABASE_URL)
  const response = await fetch(url, {
    headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`Could not look up the open round: ${response.status}`)
  const rounds = (await response.json()) as unknown[]
  return rounds.length > 0
}

/** `rejected` means that the server has other rules, usually after an update. */
export type SubmitResult = 'sent' | 'closed' | 'rejected' | 'botCheckFailed' | 'failed'

export async function submitApplication(
  application: Application,
  turnstileToken: string,
): Promise<SubmitResult> {
  try {
    const response = await fetch('/api/applications', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...application, turnstileToken }),
      signal: AbortSignal.timeout(30_000),
    })
    if (response.ok) {
      // Only our server answers with this. A wrong setup at the hosting provider
      // can answer with a web page and status 200, and then nothing was saved.
      const body = (await response.json()) as { ok?: unknown } | null
      return body?.ok === true ? 'sent' : 'failed'
    }
    if (response.status === 403) return 'botCheckFailed'
    if (response.status === 409) return 'closed'
    if (response.status === 400) return 'rejected'
    return 'failed'
  } catch {
    // No connection, no answer in time, or an answer that is not JSON.
    return 'failed'
  }
}
