import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { fetchIsOpen, submitApplication } from '../features/apply/api.ts'
import { ApplyForm } from '../features/apply/ApplyForm.tsx'

export const Route = createFileRoute('/apply')({
  loader: fetchIsOpen,
  pendingMs: 200,
  pendingComponent: () => <Page>Loading…</Page>,
  errorComponent: LoadingFailed,
  component: Apply,
})

const problems = {
  closed: 'Applications have closed in the meantime, so your application was not sent.',
  // The server refused the answers, although the browser accepted them. This happens
  // if the questions changed while someone still had the old form open.
  rejected:
    'This form has changed since you opened it, so your application was not sent. Please copy your answers, reload the page and try again.',
  botCheckFailed:
    'The bot check did not accept this attempt. Your answers are still here, so please try again.',
  // No connection, no answer in time, or a server error. The application may have
  // been saved, for example if only the answer of the server got lost.
  failed:
    'Something went wrong, and we are not sure your application arrived. Please send it again. If we already have it, we keep your first version.',
}

function Apply() {
  const isOpen = Route.useLoaderData()
  const [isSent, setIsSent] = useState(false)

  if (isSent) return <Sent />
  if (!isOpen) return <Page>Applications are closed at the moment.</Page>

  return (
    <Page>
      <ApplyForm
        onSubmit={async (application, token) => {
          const result = await submitApplication(application, token)
          if (result !== 'sent') return problems[result]
          setIsSent(true)
        }}
      />
    </Page>
  )
}

function Sent() {
  // The form is gone, so move on to the message. Screen readers then read it out.
  const message = useRef<HTMLParagraphElement>(null)
  useEffect(() => message.current?.focus(), [])

  return (
    <Page>
      <p ref={message} tabIndex={-1}>
        Thank you! We received your application.
      </p>
    </Page>
  )
}

function LoadingFailed() {
  const router = useRouter()

  return (
    <Page>
      <p role="alert">The form could not be loaded.</p>
      <button type="button" className="min-h-11 rounded border px-4" onClick={() => router.invalidate()}>
        Try again
      </button>
    </Page>
  )
}

function Page({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto grid max-w-xl gap-6 px-4 py-8">
      <h1 className="text-3xl font-bold">Join the organizing team</h1>
      {children}
    </main>
  )
}
