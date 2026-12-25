import { applicationSchema, type Application } from '../schema.ts'
import type { SendConfirmation } from './email.ts'
import type { VerifyToken } from './turnstile.ts'

/** Where applications are stored. Tests use a fake one. */
export type ApplicationStore = {
  /** Returns the id of the round that is open right now, or null. */
  findOpenRoundId: () => Promise<string | null>
  /**
   * Saves the application. If this email already applied in the round, it changes
   * nothing and returns the first application.
   */
  save: (roundId: string, application: Application) => Promise<SavedApplication>
  /** Remembers that the confirmation email was sent. */
  markConfirmed: (applicationId: string) => Promise<void>
}

export type SavedApplication = { id: string; isConfirmed: boolean }

export type Services = {
  store: ApplicationStore
  verifyToken: VerifyToken
  /** Null if no email service is set up, which only test settings allow. */
  sendConfirmation: SendConfirmation | null
}

// More than the longest valid application needs. Stops huge requests early.
const maxBodyBytes = 64 * 1024

/**
 * Handles POST /api/applications. It only uses the web standard Request and
 * Response, so it does not depend on a hosting provider.
 */
export function createApplicationsHandler({ store, verifyToken, sendConfirmation }: Services) {
  return async function handle(request: Request): Promise<Response> {
    if (request.method !== 'POST') {
      return Response.json({ error: 'method_not_allowed' }, { status: 405, headers: { allow: 'POST' } })
    }
    if (!request.headers.get('content-type')?.startsWith('application/json')) {
      return Response.json({ error: 'not_json' }, { status: 415 })
    }

    const body = await readBody(request)
    if (body === null) return Response.json({ error: 'too_large' }, { status: 413 })

    let input: unknown
    try {
      input = JSON.parse(body)
    } catch {
      return Response.json({ error: 'not_json' }, { status: 400 })
    }

    // The browser checks this too, but anyone can skip the browser.
    const result = applicationSchema.safeParse(input)
    if (!result.success) {
      const fields: Record<string, string> = {}
      for (const issue of result.error.issues) fields[issue.path.join('.')] ??= issue.message
      return Response.json({ error: 'invalid', fields }, { status: 400 })
    }

    try {
      const token = (input as { turnstileToken?: unknown }).turnstileToken
      // Real tokens have at most 2048 characters.
      const isHuman =
        typeof token === 'string' && token !== '' && token.length <= 2048 && (await verifyToken(token))
      if (!isHuman) return Response.json({ error: 'bot_check_failed' }, { status: 403 })

      const roundId = await store.findOpenRoundId()
      if (!roundId) return Response.json({ error: 'closed' }, { status: 409 })

      // The answer is the same for a repeated email, so that nobody can find
      // out whether someone else has applied.
      const saved = await store.save(roundId, result.data)
      // If the email failed the first time, applying again is a new chance to send it.
      if (!saved.isConfirmed) await confirm(saved.id, result.data.email)
      return Response.json({ ok: true })
    } catch (error) {
      // Never log the application itself, because logs are not a place for personal data.
      console.error('Could not process an application:', messageOf(error))
      return Response.json({ error: 'server_error' }, { status: 500 })
    }
  }

  /** Never throws: the application is saved, so a failed email must not look like a failure. */
  async function confirm(applicationId: string, email: string) {
    if (!sendConfirmation) return
    try {
      await sendConfirmation(applicationId, email)
      await store.markConfirmed(applicationId)
    } catch (error) {
      console.error(`Could not confirm application ${applicationId}:`, messageOf(error))
    }
  }
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'unknown error'
}

/** Reads the body as text, or returns null as soon as it is too large. */
async function readBody(request: Request) {
  const decoder = new TextDecoder()
  let text = ''
  let bytes = 0
  for await (const chunk of request.body ?? []) {
    bytes += chunk.byteLength
    if (bytes > maxBodyBytes) return null
    text += decoder.decode(chunk, { stream: true })
  }
  return text + decoder.decode()
}
