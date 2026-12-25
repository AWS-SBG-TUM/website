/** Runs the server logic on this computer: npm run dev:api. Not for production. */
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { createHandler } from './index.ts'

const port = 8787
const handle = createHandler(process.env)

createServer(async (incoming, outgoing) => {
  const url = new URL(incoming.url ?? '/', `http://127.0.0.1:${port}`)
  const hasBody = incoming.method !== 'GET' && incoming.method !== 'HEAD'
  const request = new Request(url, {
    method: incoming.method,
    headers: incoming.headers as Record<string, string>,
    body: hasBody ? Readable.toWeb(incoming) : undefined,
    duplex: 'half',
  })

  const response =
    url.pathname === '/api/applications' ? await handle(request) : new Response(null, { status: 404 })

  outgoing.writeHead(response.status, Object.fromEntries(response.headers))
  outgoing.end(await response.text())
}).listen(port, '127.0.0.1', () => {
  console.log(`API: http://127.0.0.1:${port}/api/applications`)
})
