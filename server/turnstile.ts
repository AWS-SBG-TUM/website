/** Asks whether the token from the bot check is real. Tests use a fake one. */
export type VerifyToken = (token: string) => Promise<boolean>

export function createTurnstileCheck(secretKey: string): VerifyToken {
  return async (token) => {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret: secretKey, response: token }),
      signal: AbortSignal.timeout(8000),
    })
    const result = (await response.json()) as { success: boolean; 'error-codes'?: string[] }
    if (result.success) return true

    // These mean that the visitor's token is bad: fake, too old or already used.
    const codes = result['error-codes'] ?? []
    const isBadToken = codes.some(
      (code) => code === 'invalid-input-response' || code === 'timeout-or-duplicate',
    )
    if (isBadToken) return false

    // Anything else is our problem, like a wrong secret key.
    throw new Error(`Turnstile could not check a token: ${codes.join(', ')}`)
  }
}
