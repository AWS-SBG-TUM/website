import { createHandler } from '../../src/features/apply/server/index.ts'

/** Passes requests for /api/applications to the server logic of the apply form. */
export default createHandler(process.env)

export const config = {
  path: '/api/applications',
  // Generous, because many students share one university address.
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
}
