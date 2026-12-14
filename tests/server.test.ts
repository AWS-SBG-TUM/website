import assert from 'node:assert/strict'
import { afterEach, describe, mock, test } from 'node:test'
import { createApplicationsHandler, type Services } from '../server/applications.ts'
import { createResendConfirmation } from '../server/email.ts'
import { createHandler } from '../server/index.ts'
import { createSupabaseStore } from '../server/supabase.ts'
import { createTurnstileCheck } from '../server/turnstile.ts'
import { questions } from '../src/features/apply/questions.ts'

const valid = {
  fullName: ' Ada Example ',
  email: 'Ada@Example.com',
  privacyAccepted: true,
  answers: Object.fromEntries(
    questions.map((question) => [question.id, question.type === 'choice' ? question.options[0] : 'x']),
  ),
}

const withToken = { ...valid, turnstileToken: 'good-token' }

afterEach(() => mock.restoreAll())

function post(body: string, headers: Record<string, string> = { 'content-type': 'application/json' }) {
  return new Request('http://localhost/api/applications', { method: 'POST', headers, body })
}

/** Sends a request to a handler with fake services, and returns what was saved. */
async function send(
  request: Request,
  store: Partial<Services['store']> = {},
  services: Partial<Omit<Services, 'store'>> = {},
) {
  const saved: unknown[] = []
  const emails: string[] = []
  const confirmed: string[] = []
  const handle = createApplicationsHandler({
    store: {
      findOpenRoundId: async () => 'round-1',
      save: async (roundId, application) => {
        saved.push({ roundId, ...application })
        return { id: 'application-1', isConfirmed: false }
      },
      markConfirmed: async (id) => void confirmed.push(id),
      ...store,
    },
    verifyToken: async (token) => token === 'good-token',
    sendConfirmation: async (id, email) => void emails.push(`${id} ${email}`),
    ...services,
  })
  const response = await handle(request)
  return { status: response.status, body: await response.json(), saved, emails, confirmed }
}

describe('handling a request', () => {
  test('saves a valid application with clean values', async () => {
    const { status, body, saved } = await send(post(JSON.stringify(withToken)))
    assert.equal(status, 200)
    assert.deepEqual(body, { ok: true })
    assert.deepEqual(saved, [
      { ...valid, roundId: 'round-1', fullName: 'Ada Example', email: 'ada@example.com' },
    ])
  })

  test('rejects invalid values with one message per field', async () => {
    const { status, body, saved } = await send(
      post(JSON.stringify({ ...valid, email: 'ada', privacyAccepted: false })),
    )
    assert.equal(status, 400)
    assert.deepEqual(body, {
      error: 'invalid',
      fields: {
        email: 'Please enter a valid email address.',
        privacyAccepted: 'Please accept the privacy notice.',
      },
    })
    assert.equal(saved.length, 0)
  })

  test('rejects a missing, odd or bad bot check token', async () => {
    for (const turnstileToken of [undefined, '', 5, 'x'.repeat(2049), 'bad-token']) {
      const { status, body, saved } = await send(post(JSON.stringify({ ...valid, turnstileToken })))
      assert.equal(status, 403)
      assert.deepEqual(body, { error: 'bot_check_failed' })
      assert.equal(saved.length, 0)
    }
  })

  test('saves nothing if the bot check itself is down', async () => {
    mock.method(console, 'error', () => {})
    const { status, saved, emails } = await send(post(JSON.stringify(withToken)), {}, {
      verifyToken: async () => {
        throw new Error('Cloudflare is down')
      },
    })
    assert.equal(status, 500)
    assert.equal(saved.length, 0)
    assert.equal(emails.length, 0)
  })

  test('rejects everything while no round is open', async () => {
    const { status, body, saved } = await send(post(JSON.stringify(withToken)), {
      findOpenRoundId: async () => null,
    })
    assert.equal(status, 409)
    assert.deepEqual(body, { error: 'closed' })
    assert.equal(saved.length, 0)
  })

  test('rejects other methods, other content types, broken JSON and huge bodies', async () => {
    const get = new Request('http://localhost/api/applications')
    assert.equal((await send(get)).status, 405)
    assert.equal((await send(post('a=b', { 'content-type': 'text/plain' }))).status, 415)
    assert.equal((await send(post('{'))).status, 400)
    assert.equal((await send(post(''))).status, 400)
    assert.equal((await send(post('null'))).status, 400)
    assert.equal((await send(post(JSON.stringify('x'.repeat(64 * 1024))))).status, 413)
  })

  test('reports a failed save without details', async () => {
    const log = mock.method(console, 'error', () => {})
    const { status, body } = await send(post(JSON.stringify(withToken)), {
      save: async () => {
        throw new Error('database is down')
      },
    })
    assert.equal(status, 500)
    assert.deepEqual(body, { error: 'server_error' })
    assert.equal(log.mock.callCount(), 1)
  })
})

describe('confirmation email', () => {
  const body = JSON.stringify(withToken)

  test('is sent after saving, and remembered', async () => {
    const { emails, confirmed } = await send(post(body))
    assert.deepEqual(emails, ['application-1 ada@example.com'])
    assert.deepEqual(confirmed, ['application-1'])
  })

  test('is not sent again to someone who already got it', async () => {
    const result = await send(post(body), { save: async () => ({ id: 'application-1', isConfirmed: true }) })
    assert.deepEqual(result.body, { ok: true })
    assert.equal(result.emails.length, 0)
  })

  test('that fails still means success for the applicant', async () => {
    const log = mock.method(console, 'error', () => {})
    const result = await send(post(body), {}, {
      sendConfirmation: async () => {
        throw new Error('Resend is down')
      },
    })
    assert.equal(result.status, 200)
    assert.equal(result.saved.length, 1)
    assert.deepEqual(result.confirmed, [])
    assert.doesNotMatch(String(log.mock.calls[0].arguments), /ada@example/)
  })

  test('is skipped while no email service is set up', async () => {
    const result = await send(post(body), {}, { sendConfirmation: null })
    assert.equal(result.status, 200)
    assert.deepEqual(result.confirmed, [])
  })

  test('uses the same key and text for a retry, and contains no applicant input', async () => {
    const calls: RequestInit[] = []
    mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
      calls.push(init)
      return Response.json({ id: 'email-1' })
    })
    const sendConfirmation = createResendConfirmation('re_test', 'Team <team@example.com>')
    await sendConfirmation('application-1', 'ada@example.com')
    await sendConfirmation('application-1', 'ada@example.com')

    const headers = calls[0].headers as Record<string, string>
    assert.equal(headers['idempotency-key'], 'application-confirmation/application-1')
    assert.deepEqual({ ...calls[0], signal: null }, { ...calls[1], signal: null })
    const { to, subject, text } = JSON.parse(String(calls[0].body))
    assert.deepEqual(to, ['ada@example.com'])
    assert.doesNotMatch(subject + text, /ada/i)
  })

  test('that Resend refuses is an error without the address or key', async () => {
    mock.method(globalThis, 'fetch', async () =>
      Response.json({ name: 'validation_error', message: 'Invalid: ada@example.com' }, { status: 422 }),
    )
    await assert.rejects(createResendConfirmation('re_test', 'x')('application-1', 'ada@example.com'), (error: Error) => {
      assert.match(error.message, /422, validation_error/)
      assert.doesNotMatch(error.message, /ada|re_test/)
      return true
    })
  })
})

describe('Turnstile', () => {
  const check = (result: object, status = 200) => {
    mock.method(globalThis, 'fetch', async () => Response.json(result, { status }))
    return createTurnstileCheck('top-secret')('token')
  }

  test('tells good tokens, bad tokens and our own mistakes apart', async () => {
    assert.equal(await check({ success: true }), true)
    assert.equal(await check({ success: false, 'error-codes': ['invalid-input-response'] }), false)
    assert.equal(await check({ success: false, 'error-codes': ['timeout-or-duplicate'] }), false)
    await assert.rejects(
      check({ success: false, 'error-codes': ['invalid-input-secret'] }, 400),
      (error: Error) => /invalid-input-secret/.test(error.message) && !/top-secret/.test(error.message),
    )
  })
})

describe('Supabase and settings', () => {
  test('a refused save is an error that contains no personal data', async () => {
    mock.method(globalThis, 'fetch', async () =>
      Response.json({ code: '23514', details: 'Failing row: ada@example.com' }, { status: 400 }),
    )
    const store = createSupabaseStore('http://localhost', 'secret')
    const application = { fullName: 'Ada', email: 'ada@example.com', privacyAccepted: true as const, answers: {} }
    await assert.rejects(store.save('round-1', application), (error: Error) => {
      assert.match(error.message, /23514/)
      assert.doesNotMatch(error.message, /ada|secret/i)
      return true
    })
  })

  test('a missing setting is reported by name', () => {
    assert.throws(() => createHandler({ SUPABASE_URL: 'http://localhost' }), /SUPABASE_SECRET_KEY/)
  })

  test('a malformed secret key is refused without showing it', () => {
    for (const key of ['sb_secret_abc\n', 'sb_secret_a b', 'sb_publishable_abc']) {
      assert.throws(
        () => createHandler({ SUPABASE_URL: 'http://localhost', SUPABASE_SECRET_KEY: key }),
        (error: Error) => !error.message.includes(key.trim()),
      )
    }
    const env = {
      SUPABASE_URL: 'http://localhost',
      SUPABASE_SECRET_KEY: 'sb_secret_abc',
      TURNSTILE_SECRET_KEY: 'x',
    }
    assert.throws(
      () => createHandler({ ...env, RESEND_API_KEY: 're_abc\n' }),
      (error: Error) => !error.message.includes('re_abc'),
    )
    assert.throws(() => createHandler({ ...env, RESEND_API_KEY: 're_abc' }), /APPLICATION_EMAIL_FROM/)
  })
})
