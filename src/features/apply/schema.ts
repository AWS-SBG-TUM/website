import { z } from 'zod'
import { questions, type Question } from './questions.ts'

function text(maxLength: number, requiredMessage: string) {
  return z
    .string({ error: requiredMessage })
    .trim()
    .min(1, requiredMessage)
    .max(maxLength, `Please use at most ${maxLength} characters.`)
    // The database refuses the NUL character and broken halves of emojis.
    .refine((value) => !value.includes('\0') && !/\p{Surrogate}/u.test(value), {
      error: 'Please remove invisible or broken characters, for example by typing the text again.',
    })
}

function answerSchema(question: Question): z.ZodType<string, string> {
  const requiredMessage =
    question.type === 'choice' ? 'Please choose an option.' : 'Please answer this question.'

  const schema =
    question.type === 'choice'
      ? z.enum(question.options, { error: requiredMessage })
      : text(question.maxLength, requiredMessage)

  if (question.required) return schema

  // A skipped optional question is stored as an empty string. The form always has
  // a string here, so its type says so, but a request may leave the answer out.
  return z
    .string()
    .trim()
    .default('')
    .pipe(z.union([z.literal(''), schema], { error: requiredMessage })) as z.ZodType<string, string>
}

/** Builds the validation for one application from a list of questions. */
export function createApplicationSchema(list: readonly Question[]) {
  return z.object({
    fullName: text(100, 'Please enter your name.'),
    email: z
      .string({ error: 'Please enter your email address.' })
      .trim()
      .toLowerCase()
      .min(1, { error: 'Please enter your email address.', abort: true })
      .max(254, { error: 'Please use at most 254 characters.', abort: true })
      .pipe(z.email('Please enter a valid email address.')),
    privacyAccepted: z.literal(true, { error: 'Please accept the privacy notice.' }),
    // Answers to questions that are not in the list are dropped.
    answers: z.object(
      Object.fromEntries(list.map((question) => [question.id, answerSchema(question)])),
      { error: 'Please answer the questions.' },
    ),
  })
}

export const applicationSchema = createApplicationSchema(questions)

/** A checked application: trimmed, with the email in lowercase. */
export type Application = z.output<typeof applicationSchema>
