import { isDeepStrictEqual } from "node:util"
import {
  and,
  count,
  DrizzleQueryError,
  desc,
  eq,
  isNull,
  max,
  sql,
} from "drizzle-orm"
import type { Db } from "@/db"
import { drawings, frameRevisions as revisions, users } from "@/db/schema"
import { accessibleTo } from "@/features/spaces/access"
import {
  type Frame,
  type FrameContent,
  frameContentSchema,
  frameIdSchema,
} from "./model"

export const MAX_FRAMES = 128
const MAX_REVISIONS = 256
const MAX_BYTES = 32 * 1024 * 1024

function validatedContent(input: FrameContent): FrameContent {
  const parsed = frameContentSchema.safeParse(input)
  if (!parsed.success) throw new Error("Invalid frame content")
  // Match JSONB's omission of undefined properties and reject unsupported code points.
  const json = JSON.stringify(parsed.data, (_, value) => {
    if (typeof value === "string" && /[\0\uD800-\uDFFF]/u.test(value))
      throw new Error("Invalid frame content")
    return value
  })
  return JSON.parse(json)
}

async function appendRevisions(
  tx: Db,
  rows: (typeof revisions.$inferInsert)[],
) {
  if (!rows.length) return
  try {
    await tx.insert(revisions).values(rows)
  } catch (error) {
    // Drizzle's query error includes every parameter, including private source.
    if (error instanceof DrizzleQueryError)
      throw new Error("Could not store frame revisions")
    throw error
  }
}

// The drawing lock covers the ACL, base revision and shared size budget even on first insert.
function withDrawing<T>(
  db: Db,
  userId: string,
  drawingId: string,
  lock: "share" | "update",
  work: (tx: Db) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    const [member] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .for("key share")
    if (!member) throw new Error("Drawing not found")
    const [drawing] = await tx
      .select({ id: drawings.id })
      .from(drawings)
      .where(
        and(
          eq(drawings.id, drawingId),
          accessibleTo(drawings, userId),
          isNull(drawings.deletedAt),
        ),
      )
      .for(lock)
    if (!drawing) throw new Error("Drawing not found")
    const result = await work(tx)
    if (lock === "update") {
      const latest = latestRows(tx, drawingId).as("latest")
      const [usage] = await tx
        .select({
          frames: count(),
          bytes: sql`sum(octet_length(${latest.content}::text))`.mapWith(
            Number,
          ),
        })
        .from(latest)
      if (usage.frames > MAX_FRAMES || usage.bytes > MAX_BYTES)
        throw new Error("Drawing frame limit exceeded")
    }
    return result
  })
}

type Row = typeof revisions.$inferSelect

function frame(row: Row): Frame {
  return { ...row.content, id: row.frameId, revision: row.revision }
}

export async function listFrameRows(
  db: Db,
  userId: string,
  drawingId: string,
): Promise<Frame[]> {
  return withDrawing(db, userId, drawingId, "share", async (tx) =>
    (await latestRows(tx, drawingId)).map(frame),
  )
}

function latestRows(tx: Db, drawingId: string) {
  return tx
    .selectDistinctOn([revisions.frameId])
    .from(revisions)
    .where(eq(revisions.drawingId, drawingId))
    .orderBy(revisions.frameId, desc(revisions.revision))
}

function inFrame(drawingId: string, frameId: string) {
  return and(eq(revisions.drawingId, drawingId), eq(revisions.frameId, frameId))
}

export async function frameHistoryRows(
  db: Db,
  userId: string,
  drawingId: string,
  frameId: string,
): Promise<Frame[]> {
  return withDrawing(db, userId, drawingId, "share", async (tx) => {
    const rows = await tx
      .select()
      .from(revisions)
      .where(inFrame(drawingId, frameId))
      .orderBy(desc(revisions.revision))
    return rows.map(frame)
  })
}

type Save = {
  drawingId: string
  frameId: string
  base: number
  content: FrameContent
}

export async function saveFrameRow(
  db: Db,
  userId: string,
  { drawingId, frameId, base, content }: Save,
): Promise<Frame> {
  return withDrawing(db, userId, drawingId, "update", async (tx) => {
    frameId = frameIdSchema.parse(frameId)
    content = validatedContent(content)
    const [latest] = await tx
      .select({
        revision: max(revisions.revision),
        bytes:
          sql`coalesce(sum(octet_length(${revisions.content}::text)), 0)`.mapWith(
            Number,
          ),
      })
      .from(revisions)
      .where(inFrame(drawingId, frameId))
    if ((latest?.revision ?? 0) !== base)
      throw new Error("Stale frame revision")
    if (
      base >= MAX_REVISIONS ||
      latest.bytes + Buffer.byteLength(JSON.stringify(content)) > MAX_BYTES
    )
      throw new Error("Frame history limit exceeded")
    const revision = base + 1
    await appendRevisions(tx, [
      { drawingId, frameId, revision, content, createdBy: userId },
    ])
    return { ...content, id: frameId, revision }
  })
}

export function importFrameRows(
  db: Db,
  userId: string,
  { drawingId, frames }: { drawingId: string; frames: Frame[] },
): Promise<Frame[]> {
  return withDrawing(db, userId, drawingId, "update", async (tx) => {
    if (frames.length > MAX_FRAMES)
      throw new Error("Drawing frame limit exceeded")
    const existing = new Map(
      (await latestRows(tx, drawingId)).map((row) => [row.frameId, row]),
    )
    const inserts: (typeof revisions.$inferInsert)[] = []
    const seen = new Set<string>()
    let bytes = 0
    const saved = frames.map(({ id: inputId, revision, ...source }) => {
      const id = frameIdSchema.parse(inputId)
      if (seen.has(id)) throw new Error("Duplicate frame ID")
      seen.add(id)
      const content = validatedContent(source)
      bytes += Buffer.byteLength(JSON.stringify(content))
      if (bytes > MAX_BYTES) throw new Error("Drawing frame limit exceeded")
      const current = existing.get(id)
      if (current) {
        if (!isDeepStrictEqual(current.content, content))
          throw new Error("Frame import conflict")
        return frame(current)
      }
      inserts.push({
        drawingId,
        frameId: id,
        revision: 1,
        content,
        createdBy: userId,
      })
      return { ...content, id, revision: 1 }
    })
    await appendRevisions(tx, inserts)
    return saved
  })
}
