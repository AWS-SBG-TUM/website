/** Sends confirmation emails that failed the first time: npm run resend-emails. */
import { EmailRefused, type SendConfirmation } from './email.ts'
import { connectEmail, connectStore } from './index.ts'
import type { SupabaseStore } from './supabase.ts'

type Options = {
  store: Pick<SupabaseStore, 'findUnconfirmed' | 'markConfirmed'>
  sendConfirmation: SendConfirmation
  roundId: string
  /** Without this, it only counts the missing emails. */
  send: boolean
  /** Must never receive an email address, because logs are not a place for personal data. */
  log: (line: string) => void
  /** Resend allows 10 requests per second. */
  pauseMs?: number
}

export async function resendMissing({ store, sendConfirmation, roundId, send, log, pauseMs = 200 }: Options) {
  const missing = await store.findUnconfirmed(roundId)
  log(`${missing.length} applications in round ${roundId} have no confirmation email.`)
  if (!send) {
    if (missing.length > 0) log('Nothing was sent. Add --send to send the emails.')
    return
  }

  let sent = 0
  try {
    for (const { id, email } of missing) {
      try {
        await sendConfirmation(id, email)
      } catch (error) {
        // Resend refused only this one, for example because of its address.
        // Anything else, like a used up quota, would stop the others too.
        if (!(error instanceof EmailRefused && [409, 422].includes(error.status))) throw error
        log(`Skipped application ${id}: ${error.message}`)
        continue
      }
      await store.markConfirmed(id)
      sent += 1
      await new Promise((resolve) => setTimeout(resolve, pauseMs))
    }
  } finally {
    log(`Sent ${sent} of ${missing.length}.`)
  }
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2)
    const send = args.includes('--send')
    const [roundId, ...rest] = args.filter((arg) => arg !== '--send')
    if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(roundId ?? '') || rest.length > 0) {
      throw new Error('Usage: npm run resend-emails -- <id of the round> [--send]')
    }
    const sendConfirmation = connectEmail(process.env)
    if (!sendConfirmation) throw new Error('RESEND_API_KEY is missing, so no email can be sent.')
    console.log(`Database: ${process.env.SUPABASE_URL}`)
    await resendMissing({
      store: connectStore(process.env),
      sendConfirmation,
      roundId,
      send,
      log: console.log,
    })
  } catch (error) {
    console.error('Stopped:', error instanceof Error ? error.message : 'unknown error')
    process.exitCode = 1
  }
}
