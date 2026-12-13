import type { Db } from "@/db"
import { drawingEdits } from "@/features/drawing-edits/store"
import { saveFrameRow } from "./storage"

export async function applyFrameProposal(db: Db, userId: string, id: string) {
  const edit = drawingEdits.get(id, userId)
  const screen = edit?.screen
  if (!screen || !edit || !drawingEdits.decide(id, userId, "applying"))
    return false
  try {
    await saveFrameRow(db, userId, { drawingId: edit.drawingId, ...screen })
    drawingEdits.decide(id, userId, "applied")
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    if (message === "Stale frame revision" || message === "Drawing not found") {
      drawingEdits.decide(id, userId, "stale")
      return "stale" as const
    }
    const reason = message.endsWith("limit exceeded") ? "capacity" : "retry"
    return drawingEdits.retryScreen(id, userId, reason) ? reason : false
  }
}
