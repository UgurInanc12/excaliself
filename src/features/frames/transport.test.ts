// @vitest-environment node
import { beforeAll, expect, test, vi } from "vitest"
import { db } from "@/db"
import { demoAdmin } from "@/db/demo-content"
import { drawings } from "@/db/schema"
import { frameHistory, importFrames, listFrames } from "./server"
import { saveFrameRow } from "./storage"

vi.mock("@/db", async () => {
  const { createPreviewDb } = await import("@/db/preview")
  return { db: await createPreviewDb() }
})
vi.mock("@/middleware/auth", () => ({ authMiddleware: {} }))

// Stand in for Start's wire boundary, not the handlers or storage.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      validator: (schema: { parse(input: unknown): unknown }) => ({
        handler:
          (run: (options: unknown) => Promise<Response>) =>
          async ({ data }: { data: unknown }) => {
            const context = { session: { user: demoAdmin } }
            const response = await run({ data: schema.parse(data), context })
            expect(response).toBeInstanceOf(Response)
            expect(response.headers.get("content-type")).toContain(
              "application/json",
            )
            return response
          },
      }),
    }),
  }),
}))

const drawingId = crypto.randomUUID()
const frameId = crypto.randomUUID()
const content = {
  name: "Home",
  html: "<p>Hello</p>",
  css: "",
  width: 390,
  height: 800,
  actions: [],
}
const first = { ...content, id: frameId, revision: 1 }

beforeAll(async () => {
  await db
    .insert(drawings)
    .values({ id: drawingId, name: "Plan", createdBy: demoAdmin.id })
  await saveFrameRow(db, demoAdmin.id, { drawingId, frameId, base: 0, content })
})

test("listFrames transports raw JSON and returns frames to Studio", async () => {
  expect(await listFrames({ data: { drawingId } })).toEqual([first])
})

test("frameHistory transports raw JSON and returns frames to Studio", async () => {
  expect(await frameHistory({ data: { drawingId, frameId } })).toEqual([first])
})

test("importFrames transports raw JSON and returns frames to Studio", async () => {
  const incoming = { ...first, revision: 42 }
  expect(
    await importFrames({ data: { drawingId, frames: [incoming] } }),
  ).toEqual([first])
})
