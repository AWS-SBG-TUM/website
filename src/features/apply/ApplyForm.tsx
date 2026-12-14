import { revalidateLogic, useForm } from '@tanstack/react-form'
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { questions, type Question } from './questions.ts'
import { applicationSchema, type Application } from './schema.ts'
import { Turnstile } from './Turnstile.tsx'

const defaultValues = {
  fullName: '',
  email: '',
  privacyAccepted: false,
  answers: Object.fromEntries(questions.map((question) => [question.id, ''])),
}

type Props = {
  /**
   * Receives the checked application (trimmed, with the email in lowercase) and
   * the token from the bot check.
   * Returns a message for the applicant if it could not be sent.
   */
  onSubmit: (application: Application, turnstileToken: string) => Promise<string | undefined>
}

export function ApplyForm({ onSubmit }: Props) {
  const [problem, setProblem] = useState<string>()
  const [token, setToken] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(1)
  const form = useForm({
    defaultValues,
    // Show no errors while someone fills in the form for the first time.
    // After the first submit, errors update with every change.
    validationLogic: revalidateLogic(),
    validators: { onDynamic: applicationSchema },
    // TanStack Form passes on the values as typed, so parse to get the clean ones.
    onSubmit: async ({ value }) => {
      if (!token) {
        setProblem('Please finish the bot check above, then send the form again.')
        return
      }
      setProblem(await onSubmit(applicationSchema.parse(value), token))
      // A token works only once, so get a new one for the next attempt.
      setAttempt((current) => current + 1)
    },
  })

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (form.state.isSubmitting) return

    setProblem(undefined)
    const { elements } = event.currentTarget
    await form.handleSubmit()

    // Move to the first field with an error, so nobody has to search for it.
    const invalidFields = form.state.fieldMeta as Record<string, { errors: unknown[] } | undefined>
    for (const element of elements) {
      const name = element.getAttribute('name')
      if (name && invalidFields[name]?.errors.length) {
        ;(element as HTMLElement).focus()
        break
      }
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="grid gap-6">
      <form.Field name="fullName">
        {(field) => (
          <LabeledField label="Full name" required error={messageOf(field.state.meta.errors)}>
            {(props) => (
              <input
                {...props}
                name={field.name}
                autoComplete="name"
                className={inputStyle}
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                onBlur={field.handleBlur}
              />
            )}
          </LabeledField>
        )}
      </form.Field>

      <form.Field name="email">
        {(field) => (
          <LabeledField label="Email" required error={messageOf(field.state.meta.errors)}>
            {(props) => (
              <input
                {...props}
                type="email"
                name={field.name}
                autoComplete="email"
                className={inputStyle}
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
                onBlur={field.handleBlur}
              />
            )}
          </LabeledField>
        )}
      </form.Field>

      {questions.map((question) => (
        <form.Field key={question.id} name={`answers.${question.id}`}>
          {(field) => (
            <LabeledField
              label={question.label}
              help={question.help}
              required={question.required}
              error={messageOf(field.state.meta.errors)}
            >
              {(props) => (
                <AnswerInput
                  {...props}
                  question={question}
                  name={field.name}
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                />
              )}
            </LabeledField>
          )}
        </form.Field>
      ))}

      <form.Field name="privacyAccepted">
        {(field) => (
          // Placeholder text until the team has a privacy notice to link to.
          <LabeledField
            inline
            label="I have read the privacy notice and agree to it."
            required
            error={messageOf(field.state.meta.errors)}
          >
            {(props) => (
              <input
                {...props}
                type="checkbox"
                name={field.name}
                className="mt-0.5 size-5 shrink-0"
                checked={field.state.value}
                onChange={(event) => field.handleChange(event.target.checked)}
                onBlur={field.handleBlur}
              />
            )}
          </LabeledField>
        )}
      </form.Field>

      <Turnstile key={attempt} onToken={setToken} />

      {problem && (
        <p role="alert" className="text-red-700">
          {problem}
        </p>
      )}

      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          // Not `disabled`, because that would take the keyboard focus away.
          <button
            type="submit"
            aria-disabled={isSubmitting}
            className="min-h-11 rounded border px-4 py-2 font-bold aria-disabled:opacity-50"
          >
            {isSubmitting ? 'Sending…' : 'Send application'}
          </button>
        )}
      </form.Subscribe>
    </form>
  )
}

// 16px text (text-base), because iPhones zoom in on inputs with smaller text.
const inputStyle = 'w-full min-h-11 rounded border px-3 py-2 text-base aria-invalid:border-red-700'

type InputProps = {
  id: string
  'aria-required': boolean
  'aria-invalid': boolean
  'aria-describedby': string | undefined
}

/** Connects a label, help text and error message to one input. */
function LabeledField(props: {
  label: string
  help?: string
  required: boolean
  error: string | undefined
  /** Puts the input in front of the label, for checkboxes. */
  inline?: boolean
  children: (props: InputProps) => ReactNode
}) {
  const id = useId()
  const helpId = props.help && `${id}-help`
  const errorId = props.error && `${id}-error`

  const label = (
    <label htmlFor={id} className={props.inline ? undefined : 'font-bold'}>
      {props.label}
      {!props.required && <span className="font-normal"> (optional)</span>}
    </label>
  )
  const input = props.children({
    id,
    'aria-required': props.required,
    'aria-invalid': Boolean(props.error),
    'aria-describedby': [helpId, errorId].filter(Boolean).join(' ') || undefined,
  })

  return (
    <div className="grid gap-1">
      {props.inline ? (
        <div className="flex gap-3">
          {input}
          {label}
        </div>
      ) : (
        label
      )}
      {props.help && (
        <p id={helpId} className="text-sm">
          {props.help}
        </p>
      )}
      {!props.inline && input}
      {props.error && (
        <p id={errorId} className="text-sm text-red-700">
          {props.error}
        </p>
      )}
    </div>
  )
}

/** Picks the input that fits the type of a question. */
function AnswerInput({
  question,
  onChange,
  ...props
}: InputProps & {
  question: Question
  name: string
  value: string
  onChange: (value: string) => void
  onBlur: () => void
}) {
  switch (question.type) {
    case 'shortText':
      return (
        <input
          {...props}
          className={inputStyle}
          onChange={(event) => onChange(event.target.value)}
        />
      )
    case 'longText':
      return (
        <textarea
          {...props}
          rows={6}
          className={inputStyle}
          onChange={(event) => onChange(event.target.value)}
        />
      )
    case 'choice':
      return (
        <select
          {...props}
          className={inputStyle}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Please choose</option>
          {question.options.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      )
  }
}

function messageOf(errors: ReadonlyArray<{ message: string } | undefined>) {
  return errors[0]?.message
}
