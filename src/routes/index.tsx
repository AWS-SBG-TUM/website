import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  return (
    <main className="grid min-h-dvh place-items-center">
      <h1 className="text-5xl font-bold">AWSTUM.DE</h1>
    </main>
  )
}
