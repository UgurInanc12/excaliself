// The member's side of proposed drawing edits: their tab reads its open
// proposal and reports Apply, Discard, or a stale scene.

import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { db } from "@/db"
import { applyFrameProposal } from "@/features/frames/apply"
import { listFrameRows } from "@/features/frames/storage"
import { listUpdates } from "@/features/list-updates/hub"
import { EDITS_CHANGED } from "@/features/list-updates/protocol"
import { authMiddleware } from "@/middleware/auth"
import { drawingEdits } from "./store"

/** The signed-in member's open proposal on a drawing, or null. */
export const getDrawingEdit = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.string())
  .handler(async ({ data: drawingId, context }) => {
    const edit = drawingEdits.pending(context.session.user.id, drawingId)
    if (!edit) return null
    if (edit.screen) await listFrameRows(db, context.session.user.id, drawingId)
    const { id, client, summary, base, files } = edit
    // A string: elements are untyped JSON, which server functions won't type.
    return {
      id,
      client,
      summary,
      base,
      elements: JSON.stringify(edit.elements),
      screen: edit.screen,
      files,
    }
  })

/** False when another tab decided first, or the proposal was replaced or expired. */
export const decideDrawingEdit = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      id: z.string(),
      decision: z.enum(["applying", "applied", "discarded", "stale"]),
    }),
  )
  .handler(async ({ data, context }) => {
    const userId = context.session.user.id
    if (
      drawingEdits.get(data.id, userId)?.screen &&
      data.decision !== "discarded"
    ) {
      if (data.decision !== "applying") return false
      const applied = await applyFrameProposal(db, userId, data.id)
      listUpdates.notify(EDITS_CHANGED)
      return applied
    }
    const decided = drawingEdits.decide(
      data.id,
      context.session.user.id,
      data.decision,
    )
    // The member's other tabs drop the card.
    if (decided) listUpdates.notify(EDITS_CHANGED)
    return decided
  })
