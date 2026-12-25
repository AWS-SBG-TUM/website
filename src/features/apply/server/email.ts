/** Sends the confirmation email. Throws if it was not accepted. Tests use a fake one. */
export type SendConfirmation = (applicationId: string, email: string) => Promise<void>

/** Resend answered, but did not accept the email. */
export class EmailRefused extends Error {
  readonly status: number

  constructor(status: number, name: string | undefined) {
    super(`Resend did not accept the email: status ${status}, ${name}`)
    this.status = status
  }
}

// Placeholder text until the team decides.
// Keep it free of anything the applicant entered, like their name. Anyone can type
// in someone else's address, and could otherwise use the form to send them messages.
const subject = 'We received your application'
const text = `Hello,

thank you for applying to the organizing team of the AWS Student Builder Group at TUM.
We received your application and will get back to you.

AWS Student Builder Group at TUM
`

export function createResendConfirmation(apiKey: string, from: string): SendConfirmation {
  return async (applicationId, email) => {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
        // Resend ignores a repeated request with the same key for 24 hours, so
        // trying again never sends a second email.
        'idempotency-key': `application-confirmation/${applicationId}`,
      },
      body: JSON.stringify({ from, to: [email], subject, text }),
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) {
      // Only the error name. The message can contain the email address.
      const { name } = (await response.json().catch(() => ({}))) as { name?: string }
      throw new EmailRefused(response.status, name)
    }
  }
}
