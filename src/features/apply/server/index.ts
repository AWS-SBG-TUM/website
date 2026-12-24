import { createApplicationsHandler } from './applications.ts'
import { createResendConfirmation } from './email.ts'
import { createSupabaseStore } from './supabase.ts'
import { createTurnstileCheck } from './turnstile.ts'

/**
 * Connects the request handler to the real services. A hosting provider needs
 * one small file that passes its requests to this handler.
 *
 * This is the only file that reads secrets. Never import it from browser code.
 */
export function createHandler(env: Record<string, string | undefined>) {
  function read(name: string) {
    const value = env[name]
    if (!value) throw new Error(`The environment variable ${name} is missing. See .env.example.`)
    return value
  }

  const secretKey = read('SUPABASE_SECRET_KEY')
  // Catches a wrong key, and stray characters that would make later errors print it.
  if (!/^sb_secret_[\w-]+$/.test(secretKey)) {
    throw new Error('SUPABASE_SECRET_KEY must start with sb_secret_ and have no spaces or line breaks.')
  }

  const turnstileKey = read('TURNSTILE_SECRET_KEY')
  if (/^[123]x0{10}/.test(turnstileKey)) {
    console.warn('Turnstile uses a test key, so it does not stop any bots. Never do this in production.')
  }

  const resendKey = env.RESEND_API_KEY
  if (!resendKey) {
    console.warn('RESEND_API_KEY is not set, so applicants get no confirmation email.')
  } else if (!/^re_\w+$/.test(resendKey)) {
    throw new Error('RESEND_API_KEY must start with re_ and have no spaces or line breaks.')
  }

  return createApplicationsHandler({
    store: createSupabaseStore(read('SUPABASE_URL'), secretKey),
    verifyToken: createTurnstileCheck(turnstileKey),
    sendConfirmation: resendKey
      ? createResendConfirmation(resendKey, read('APPLICATION_EMAIL_FROM'))
      : null,
  })
}
