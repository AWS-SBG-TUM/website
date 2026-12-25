import assert from 'node:assert/strict'
import { afterEach, describe, mock, test } from 'node:test'
import { submitApplication } from './api.ts'

// Tests are checked with the types of Node, which do not know Vite's settings.
declare global {
  interface ImportMeta {
    env: Record<string, string>
  }
}

const application = {
  fullName: 'Ada Example',
  email: 'ada@example.com',
  privacyAccepted: true as const,
  answers: {},
}

afterEach(() => mock.restoreAll())

function submitWith(response: Response) {
  mock.method(globalThis, 'fetch', async () => response)
  return submitApplication(application, 'token')
}

describe('sending an application', () => {
  test('succeeds only if our server confirms it', async () => {
    assert.equal(await submitWith(Response.json({ ok: true })), 'sent')
  })

  test('fails if something else answers with status 200', async () => {
    const page = new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
    assert.equal(await submitWith(page), 'failed')
    for (const body of [null, {}, { ok: false }, { ok: 'true' }]) {
      assert.equal(await submitWith(Response.json(body)), 'failed')
    }
  })

  test('tells the refusals of our server apart', async () => {
    const expected = { 400: 'rejected', 403: 'botCheckFailed', 409: 'closed', 500: 'failed' }
    for (const [status, result] of Object.entries(expected)) {
      assert.equal(await submitWith(Response.json({}, { status: Number(status) })), result)
    }
  })
})
