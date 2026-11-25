import { createFileRoute } from '@tanstack/react-router'
import { Shell } from '#/client/Shell'

export const Route = createFileRoute('/papan/$boardId')({
  ssr: false, // the canvas is client-only
  component: Board,
})

function Board() {
  const { boardId } = Route.useParams()
  return <Shell boardId={boardId} />
}
