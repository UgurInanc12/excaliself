// @vitest-environment node
import { eq } from "drizzle-orm"
import { beforeAll, expect, test, vi } from "vitest"
import { demoAdmin } from "@/db/demo-content"
import type { Db } from "@/db/index"
import { createPreviewDb } from "@/db/preview"
import { drawings, frameRevisions, users } from "@/db/schema"
import {
  frameHistoryRows,
  importFrameRows,
  listFrameRows,
  saveFrameRow,
} from "./storage"

const owner = demoAdmin.id
const frameId: string = crypto.randomUUID()
const content = {
  name: "Home",
  html: "<p>Hello</p>",
  css: "p { color: red }",
  width: 390,
  height: 800,
  actions: [],
}

let db: Db
beforeAll(async () => {
  db = await createPreviewDb()
}, 30_000)

async function drawing() {
  const id = crypto.randomUUID()
  await db.insert(drawings).values({ id, name: "Plan", createdBy: owner })
  return id
}

test("purging a drawing removes its revisions", async () => {
  const drawingId = await drawing()
  await db
    .insert(frameRevisions)
    .values({ drawingId, frameId, revision: 1, content })
  await db.delete(drawings).where(eq(drawings.id, drawingId))
  expect(
    await db
      .select()
      .from(frameRevisions)
      .where(eq(frameRevisions.drawingId, drawingId)),
  ).toEqual([])
})

test("restore appends a copy without changing the scene or losing history", async () => {
  const drawingId = await drawing()
  const save = (base: number, name: string) =>
    saveFrameRow(db, owner, {
      drawingId,
      frameId,
      base,
      content: { ...content, name },
    })
  const first = await save(0, content.name)
  const edit = await save(1, "Other")
  const restored = await save(2, first.name)
  expect(first).toEqual({ ...content, id: frameId, revision: 1 })
  expect(restored).toEqual({ ...first, revision: 3 })
  expect(await listFrameRows(db, owner, drawingId)).toEqual([restored])
  expect(await frameHistoryRows(db, owner, drawingId, frameId)).toEqual([
    restored,
    edit,
    first,
  ])
  const [row] = await db
    .select()
    .from(drawings)
    .where(eq(drawings.id, drawingId))
  expect(row?.data).toBe("{}")
})

test("only current members with live drawing access can read or write source", async () => {
  const drawingId = await drawing()
  const member = crypto.randomUUID()
  await db
    .insert(users)
    .values({ id: member, email: "member@example.com", name: "Member" })
  const save = (userId: string, base: number) =>
    saveFrameRow(db, userId, { drawingId, frameId, base, content })
  const denied = async (userId: string, base: number) => {
    await expect(listFrameRows(db, userId, drawingId)).rejects.toThrow(
      "Drawing not found",
    )
    await expect(
      frameHistoryRows(db, userId, drawingId, frameId),
    ).rejects.toThrow("Drawing not found")
    await expect(save(userId, base)).rejects.toThrow("Drawing not found")
  }
  const first = await save(owner, 0)
  await denied(member, 1)
  await db
    .update(drawings)
    .set({ space: "team" })
    .where(eq(drawings.id, drawingId))
  await denied("guest", 1)
  expect(await listFrameRows(db, member, drawingId)).toEqual([first])
  const second = await save(member, 1)
  await db.delete(users).where(eq(users.id, member))
  await denied(member, 2)
  await db
    .update(drawings)
    .set({ deletedAt: new Date() })
    .where(eq(drawings.id, drawingId))
  await denied(owner, 2)
  await db
    .update(drawings)
    .set({ deletedAt: null })
    .where(eq(drawings.id, drawingId))
  expect(await frameHistoryRows(db, owner, drawingId, frameId)).toEqual([
    second,
    first,
  ])
})

test("only one save wins a shared base and a guessed future base cannot skip revisions", async () => {
  const drawingId = await drawing()
  const save = (base: number) =>
    saveFrameRow(db, owner, { drawingId, frameId, base, content })
  expect(await frameHistoryRows(db, owner, drawingId, frameId)).toEqual([])
  await expect(save(5)).rejects.toThrow(/stale/i)
  const results = await Promise.allSettled([save(0), save(0)])
  expect(
    results.filter((result) => result.status === "fulfilled"),
  ).toHaveLength(1)
  await expect(save(0)).rejects.toThrow(/stale/i)
  expect(await frameHistoryRows(db, owner, drawingId, frameId)).toHaveLength(1)
})

test("imports create only, retry equal content and roll back mixed conflicts", async () => {
  const drawingId = await drawing()
  const first = { ...content, id: frameId, revision: 7 }
  const second = { ...first, id: crypto.randomUUID(), name: "Two" }
  const batch = [first, second]
  const expected = batch.map((item) => ({ ...item, revision: 1 }))
  await expect(
    importFrameRows(db, "guest", { drawingId, frames: batch }),
  ).rejects.toThrow("Drawing not found")
  const load = (frames: typeof batch) =>
    importFrameRows(db, owner, { drawingId, frames })
  expect(await load(batch)).toEqual(expected)
  expect(await load(batch)).toEqual(expected)
  const extra = { ...first, id: crypto.randomUUID() }
  await expect(load([extra, { ...second, name: "Changed" }])).rejects.toThrow(
    /conflict/i,
  )
  expect(await listFrameRows(db, owner, drawingId)).toHaveLength(2)
  expect(await frameHistoryRows(db, owner, drawingId, frameId)).toEqual([
    expected[0],
  ])
})

test("invalid or duplicate frame IDs and oversized UTF-8 payloads cannot be persisted", async () => {
  const drawingId = await drawing()
  const item = { ...content, id: frameId, revision: 0 }
  const huge = { ...item, html: "界".repeat(550_000) }
  const load = (frames: (typeof item)[]) =>
    importFrameRows(db, owner, { drawingId, frames })
  await expect(load([huge])).rejects.toThrow(/invalid/i)
  await expect(
    load([item, { ...item, id: frameId.toUpperCase() }]),
  ).rejects.toThrow(/duplicate/i)
  await expect(load([{ ...item, id: "bad" }])).rejects.toThrow(/invalid/i)
  await expect(
    saveFrameRow(db, owner, {
      drawingId,
      frameId,
      base: 0,
      content: { ...content, html: huge.html },
    }),
  ).rejects.toThrow(/invalid/i)
  expect(await listFrameRows(db, owner, drawingId)).toEqual([])
})

test("drawing limits apply to latest frames across imports and individual saves", async () => {
  const drawingId = await drawing()
  const frames = Array.from({ length: 128 }, () => ({
    ...content,
    id: crypto.randomUUID(),
    revision: 1,
  }))
  await importFrameRows(db, owner, { drawingId, frames })
  await saveFrameRow(db, owner, {
    drawingId,
    frameId: frames[0].id,
    base: 1,
    content,
  })
  await expect(
    saveFrameRow(db, owner, { drawingId, frameId, base: 0, content }),
  ).rejects.toThrow(/limit/i)
  await expect(
    importFrameRows(db, owner, {
      drawingId,
      frames: [{ ...content, id: frameId, revision: 0 }],
    }),
  ).rejects.toThrow(/limit/i)
  expect(await listFrameRows(db, owner, drawingId)).toHaveLength(128)
})

test("oversized batches are refused before storing any source", async () => {
  const drawingId = await drawing()
  const html = "x".repeat(1_500_000)
  const frames = Array.from({ length: 23 }, () => ({
    ...content,
    html,
    id: crypto.randomUUID(),
    revision: 1,
  }))
  const outcome = await importFrameRows(db, owner, { drawingId, frames }).then(
    () => "saved",
    (error: Error) => error.message,
  )
  expect(outcome).toMatch(/limit/i)
  expect(
    await db.$count(frameRevisions, eq(frameRevisions.drawingId, drawingId)),
  ).toBe(0)
}, 30_000)

test("server functions use the authenticated member and validate the request envelope", async () => {
  const drawingId = await drawing()
  const authMiddleware = {}
  vi.doMock("@/db", () => ({ db }))
  vi.doMock("@/middleware/auth", () => ({ authMiddleware }))
  // Vitest does not run Start's server function transform.
  vi.doMock("@tanstack/react-start", () => ({
    createServerFn: () => ({
      middleware(chain: unknown[]) {
        expect(chain).toContain(authMiddleware)
        return this
      },
      validator(schema: { parse(input: unknown): unknown }) {
        return {
          handler:
            (run: (args: unknown) => unknown) =>
            async ({ data }: { data: unknown }) =>
              run({
                data: schema.parse(data),
                context: { session: { user: { id: owner } } },
              }),
        }
      },
    }),
  }))
  const { saveFrame, listFrames, frameHistory, importFrames } = await import(
    "./server"
  )
  const data = { drawingId, frameId, base: 0, content }
  await expect(saveFrame({ data: { ...data, base: -1 } })).rejects.toThrow()
  await expect(
    frameHistory({ data: { drawingId, frameId: "bad" } }),
  ).rejects.toThrow()
  const saved = await saveFrame({ data })
  expect(await importFrames({ data: { drawingId, frames: [saved] } })).toEqual([
    saved,
  ])
  expect(await listFrames({ data: { drawingId } })).toEqual([saved])
  expect(await frameHistory({ data: { drawingId, frameId } })).toEqual([saved])
})

test("a full history refuses another save without trimming old revisions", async () => {
  const drawingId = await drawing()
  await db.insert(frameRevisions).values(
    Array.from({ length: 256 }, (_, i) => ({
      drawingId,
      frameId,
      revision: i + 1,
      content,
    })),
  )
  await expect(
    saveFrameRow(db, owner, { drawingId, frameId, base: 256, content }),
  ).rejects.toThrow(/limit/i)
  expect(await frameHistoryRows(db, owner, drawingId, frameId)).toHaveLength(
    256,
  )
})

test("source that cannot be encoded as Postgres JSONB is rejected without echoing it", async () => {
  const drawingId = await drawing()
  for (const html of ["private\0", "private\ud800"]) {
    await expect(
      saveFrameRow(db, owner, {
        drawingId,
        frameId,
        base: 0,
        content: { ...content, html },
      }),
    ).rejects.toThrow(/^Invalid frame content$/)
  }
})

test("an omitted optional action field and undefined retry as the same JSON content", async () => {
  const drawingId = await drawing()
  const action = {
    id: "prev",
    label: "Back",
    selector: "button",
    kind: "back" as const,
    target: undefined,
  }
  const frames = [{ ...content, actions: [action], id: frameId, revision: 1 }]
  const saved = await importFrameRows(db, owner, { drawingId, frames })
  expect(await importFrameRows(db, owner, { drawingId, frames })).toEqual(saved)
})

test("the same frame UUID in two accessible drawings has independent source and history", async () => {
  const left = await drawing()
  const right = await drawing()
  const saved = await saveFrameRow(db, owner, {
    drawingId: left,
    frameId,
    base: 0,
    content,
  })
  expect(await frameHistoryRows(db, owner, right, frameId)).toEqual([])
  const other = await saveFrameRow(db, owner, {
    drawingId: right,
    frameId,
    base: 0,
    content: { ...content, html: "Other" },
  })
  expect(await listFrameRows(db, owner, left)).toEqual([saved])
  expect(await frameHistoryRows(db, owner, right, frameId)).toEqual([other])
})
