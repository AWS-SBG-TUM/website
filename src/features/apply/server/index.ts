import { createApplicationsHandler } from './applications.ts'
import { createResendConfirmation } from './email.ts'
import { createSupabaseStore } from './supabase.ts'
import { createTurnstileCheck } from './turnstile.ts'

type Env = Record<string, string | undefined>

/**
 * Connects the request handler to the real services. A hosting provider needs
 * one small file that passes its requests to this handler.
 *
 * This is the only file that reads secrets. Never import it from browser code.
 */
export function createHandler(env: Env) {
  const store = connectStore(env)

  const turnstileKey = read(env, 'TURNSTILE_SECRET_KEY')
  if (/^[123]x0{10}/.test(turnstileKey)) {
    allowOnlyInTests(env, 'TURNSTILE_SECRET_KEY is a test key, so it does not stop any bots.')
  }

  return createApplicationsHandler({
    store,
    verifyToken: createTurnstileCheck(turnstileKey),
    sendConfirmation: connectEmail(env),
  })
}

export function connectStore(env: Env) {
  const secretKey = read(env, 'SUPABASE_SECRET_KEY')
  // Catches a wrong key, and stray characters that would make later errors print it.
  if (!/^sb_secret_[\w-]+$/.test(secretKey)) {
    throw new Error('SUPABASE_SECRET_KEY must start with sb_secret_ and have no spaces or line breaks.')
  }
  return createSupabaseStore(read(env, 'SUPABASE_URL'), secretKey)
}

/** Returns null if there is no Resend key, which only test settings allow. */
export function connectEmail(env: Env) {
  const resendKey = env.RESEND_API_KEY
  if (!resendKey) {
    allowOnlyInTests(env, 'RESEND_API_KEY is not set, so applicants get no confirmation email.')
    return null
  }
  if (!/^re_\w+$/.test(resendKey)) {
    throw new Error('RESEND_API_KEY must start with re_ and have no spaces or line breaks.')
  }
  return createResendConfirmation(resendKey, read(env, 'APPLICATION_EMAIL_FROM'))
}

function read(env: Env, name: string) {
  const value = env[name]
  if (!value) throw new Error(`The environment variable ${name} is missing. See .env.example.`)
  return value
}

/**
 * Stops the server, unless this is local work or a deploy preview. Otherwise a wrong
 * setup would quietly run without bot protection or emails.
 */
function allowOnlyInTests(env: Env, problem: string) {
  if (env.ALLOW_TEST_SETTINGS !== 'true') {
    throw new Error(`${problem} See ALLOW_TEST_SETTINGS in .env.example.`)
  }
  console.warn(problem)
}
