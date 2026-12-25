import type { ApplicationStore } from './applications.ts'

export type SupabaseStore = ApplicationStore & {
  /** Returns the applications of a round that have no confirmation email, at most 1000. */
  findUnconfirmed: (roundId: string) => Promise<{ id: string; email: string }[]>
}

/**
 * Stores applications in Supabase through its REST API.
 * The secret key skips row level security, so the checks here have to be right.
 */
export function createSupabaseStore(url: string, secretKey: string): SupabaseStore {
  async function call(step: string, path: string, init?: RequestInit) {
    const response = await fetch(new URL(`/rest/v1/${path}`, url), {
      ...init,
      headers: { apikey: secretKey, 'content-type': 'application/json', ...init?.headers },
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) {
      // Only the code. The message and details can contain what the applicant entered.
      const { code } = (await response.json().catch(() => ({}))) as { code?: string }
      throw new Error(`Supabase could not ${step}: status ${response.status}, code ${code}`)
    }
    return response
  }

  return {
    async findOpenRoundId() {
      const query = new URLSearchParams({
        select: 'id',
        is_open: 'eq.true',
        // "now" is the clock of the database.
        or: '(closes_at.is.null,closes_at.gt.now)',
      })
      const response = await call('look up the open round', `application_rounds?${query}`)
      const rounds = (await response.json()) as { id: string }[]
      return rounds[0]?.id ?? null
    },

    async save(roundId, application) {
      type Row = { id: string; confirmation_sent_at: string | null }
      const columns = 'select=id,confirmation_sent_at'

      const response = await call('save the application', `applications?on_conflict=round_id,email&${columns}`, {
        method: 'POST',
        headers: { prefer: 'resolution=ignore-duplicates,return=representation' },
        body: JSON.stringify({
          round_id: roundId,
          full_name: application.fullName,
          email: application.email,
          answers: application.answers,
          privacy_accepted_at: new Date().toISOString(),
        }),
      })
      let [row] = (await response.json()) as Row[]

      if (!row) {
        // Nothing was added, so this email already applied in this round.
        const filter = new URLSearchParams({ round_id: `eq.${roundId}`, email: `eq.${application.email}` })
        const existing = await call('find the first application', `applications?${filter}&${columns}`)
        row = ((await existing.json()) as Row[])[0]
      }
      if (!row) throw new Error('Supabase neither saved nor found the application')
      return { id: row.id, isConfirmed: row.confirmation_sent_at !== null }
    },

    async markConfirmed(applicationId) {
      await call('record the confirmation', `applications?id=eq.${applicationId}`, {
        method: 'PATCH',
        headers: { prefer: 'return=minimal' },
        body: JSON.stringify({ confirmation_sent_at: new Date().toISOString() }),
      })
    },

    async findUnconfirmed(roundId) {
      const query = new URLSearchParams({
        select: 'id,email',
        round_id: `eq.${roundId}`,
        confirmation_sent_at: 'is.null',
        order: 'id',
      })
      const response = await call('find missing confirmations', `applications?${query}`)
      return (await response.json()) as { id: string; email: string }[]
    },
  }
}
