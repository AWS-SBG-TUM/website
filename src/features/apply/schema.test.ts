import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { questions, type Question } from './questions.ts'
import { createApplicationSchema } from './schema.ts'

// Own questions, so these tests keep working when the real ones change.
const testQuestions: Question[] = [
  { id: 'city', label: 'City', type: 'shortText', required: true, maxLength: 10 },
  { id: 'notes', label: 'Notes', type: 'longText', required: false, maxLength: 20 },
  { id: 'team', label: 'Team', type: 'choice', required: true, options: ['Events', 'Tech'] },
  { id: 'size', label: 'Size', type: 'choice', required: false, options: ['S', 'M'] },
]
const schema = createApplicationSchema(testQuestions)

const answers = { city: 'Munich', notes: 'Hi', team: 'Tech', size: 'M' }
const valid = { fullName: 'Ada Example', email: 'ada@example.com', privacyAccepted: true, answers }

/** Returns the errors as { 'answers.city': ['message'] }. */
function errorsOf(input: unknown) {
  const errors: Record<string, string[]> = {}
  for (const issue of schema.safeParse(input).error?.issues ?? []) {
    const path = issue.path.join('.')
    errors[path] = [...(errors[path] ?? []), issue.message]
  }
  return errors
}

describe('fixed fields', () => {
  test('accepts a valid application', () => {
    assert.deepEqual(schema.parse(valid), valid)
  })

  test('trims text and lowercases the email', () => {
    const result = schema.parse({ ...valid, fullName: '  Ada  ', email: ' Ada@Example.COM ' })
    assert.equal(result.fullName, 'Ada')
    assert.equal(result.email, 'ada@example.com')
  })

  test('rejects missing and blank values with one message each', () => {
    const fixed = {
      fullName: ['Please enter your name.'],
      email: ['Please enter your email address.'],
      privacyAccepted: ['Please accept the privacy notice.'],
    }
    assert.deepEqual(errorsOf({ answers }), fixed)
    assert.deepEqual(
      errorsOf({ fullName: ' ', email: ' ', privacyAccepted: false, answers }),
      fixed,
    )
  })

  test('rejects invalid emails', () => {
    for (const email of ['ada', 'ada@', '@example.com', 'a b@example.com', 'ada@example']) {
      assert.deepEqual(errorsOf({ ...valid, email }), {
        email: ['Please enter a valid email address.'],
      })
    }
  })

  test('enforces the length limits', () => {
    assert.deepEqual(errorsOf({ ...valid, fullName: 'a'.repeat(100) }), {})
    assert.deepEqual(Object.keys(errorsOf({ ...valid, fullName: 'a'.repeat(101) })), ['fullName'])
    const email = `${'a'.repeat(250)}@example.com`
    assert.deepEqual(errorsOf({ ...valid, email }), {
      email: ['Please use at most 254 characters.'],
    })
  })

  test('rejects characters that the database refuses, but accepts emojis', () => {
    const message =
      'Please remove invisible or broken characters, for example by typing the text again.'
    for (const bad of ['a\0b', 'a\ud83d', '\ude00a']) {
      assert.deepEqual(errorsOf({ ...valid, fullName: bad, answers: { ...answers, city: bad } }), {
        fullName: [message],
        'answers.city': [message],
      })
    }
    assert.deepEqual(errorsOf({ ...valid, fullName: 'Zoë 😀' }), {})
  })

  test('rejects input that is not an application', () => {
    for (const input of [null, 'text', [], { ...valid, answers: null }, { ...valid, answers: 'x' }]) {
      assert.equal(schema.safeParse(input).success, false)
    }
  })
})

describe('questions', () => {
  test('rejects missing and blank required answers', () => {
    const expected = {
      'answers.city': ['Please answer this question.'],
      'answers.team': ['Please choose an option.'],
    }
    assert.deepEqual(errorsOf({ ...valid, answers: {} }), expected)
    assert.deepEqual(errorsOf({ ...valid, answers: { city: ' ', team: '' } }), expected)
  })

  test('stores skipped optional answers as an empty string', () => {
    const result = schema.parse({ ...valid, answers: { city: 'Munich', team: 'Tech', notes: ' ' } })
    assert.deepEqual(result.answers, { city: 'Munich', notes: '', team: 'Tech', size: '' })
  })

  test('checks optional answers when they are given', () => {
    const errors = errorsOf({ ...valid, answers: { ...answers, notes: 'a'.repeat(21), size: 'XL' } })
    assert.deepEqual(errors, {
      'answers.notes': ['Please use at most 20 characters.'],
      'answers.size': ['Please choose an option.'],
    })
  })

  test('rejects text that is too long, unknown options and wrong types', () => {
    assert.deepEqual(
      errorsOf({ ...valid, answers: { ...answers, city: 'a'.repeat(11), team: 'Other' } }),
      {
        'answers.city': ['Please use at most 10 characters.'],
        'answers.team': ['Please choose an option.'],
      },
    )
    assert.deepEqual(Object.keys(errorsOf({ ...valid, answers: { ...answers, city: 5 } })), [
      'answers.city',
    ])
  })

  test('drops answers to unknown questions', () => {
    const result = schema.parse({ ...valid, answers: { ...answers, extra: 'x' } })
    assert.deepEqual(result.answers, answers)
  })
})

describe('the real question list', () => {
  test('has unique, simple ids', () => {
    const ids = questions.map((question) => question.id)
    assert.equal(new Set(ids).size, ids.length)
    for (const id of ids) assert.match(id, /^[a-z][a-zA-Z0-9]*$/)
  })

  test('always fits into the database', () => {
    // The limit of the `answers` column, see src/supabase/migrations.
    const maxBytes = 32768
    // Worst case: every answer has the maximum length and only contains
    // characters that take up 6 bytes in JSON, like control characters.
    const longest = Object.fromEntries(
      questions.map((question) => [
        question.id,
        question.type === 'choice'
          ? question.options.reduce((a, b) => (a.length > b.length ? a : b))
          : '\u0001'.repeat(question.maxLength),
      ]),
    )
    // Postgres adds a space after every colon and comma.
    const bytes = Buffer.byteLength(JSON.stringify(longest)) + 2 * questions.length
    assert.ok(bytes <= maxBytes, `Answers can be ${bytes} bytes, but only ${maxBytes} fit.`)
  })
})
