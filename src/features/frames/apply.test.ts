// @vitest-environment node
import { expect, it, vi } from "vitest"
import type { Db } from "@/db"
import { drawingEdits } from "@/features/drawing-edits/store"
import { applyFrameProposal } from "./apply"
import { saveFrameRow } from "./storage"

vi.mock("./storage", () => ({ saveFrameRow: vi.fn() }))
const db = {} as Db
const content = {
  name: "Frame",
  html: "Draft",
  css: "",
  actions: [],
  width: 390,
  height: 600,
}
function propose() {
  return drawingEdits.propose({
    drawingId: "demo",
    userId: "owner",
    client: "local",
    summary: "Design",
    elements: [],
    base: {},
    changes: [],
    files: [],
    screen: { frameId: crypto.randomUUID(), base: 0, content },
  })
}
it.each([
  ["Frame history limit exceeded", "capacity"],
  ["Drawing frame limit exceeded", "capacity"],
  ["Temporary database issue", "retry"],
])("can recover: %s", async (message, outcome) => {
  const edit = propose()
  vi.mocked(saveFrameRow).mockRejectedValueOnce(new Error(message))
  expect(await applyFrameProposal(db, "owner", edit.id)).toBe(outcome)
  expect(drawingEdits.pending("owner", "demo")?.screen?.content).toEqual(
    content,
  )
  expect(await applyFrameProposal(db, "owner", edit.id)).toBe(true)
  expect(drawingEdits.get(edit.id, "owner")?.status).toBe("applied")
})
it("only conflicts report stale", async () => {
  const edit = propose()
  vi.mocked(saveFrameRow).mockRejectedValueOnce(
    new Error("Stale frame revision"),
  )
  expect(await applyFrameProposal(db, "owner", edit.id)).toBe("stale")
  expect(edit.status).toBe("stale")
})
it("does not requeue an older proposal if a newer one arrived during a write", async () => {
  const edit = propose()
  vi.mocked(saveFrameRow).mockImplementationOnce(async () => {
    propose()
    throw new Error("Temporary")
  })
  await applyFrameProposal(db, "owner", edit.id)
  expect(edit.status).toBe("replaced")
  expect(drawingEdits.pending("owner", "demo")?.id).not.toBe(edit.id)
})
