"use server"

import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { db } from "@/db"
import { authMiddleware } from "@/middleware/auth"
import { type Frame, frameContentSchema, frameIdSchema } from "./model"
import {
  frameHistoryRows,
  importFrameRows,
  listFrameRows,
  MAX_FRAMES,
  saveFrameRow,
} from "./storage"

const drawing = z.strictObject({ drawingId: z.string().min(1).max(256) })
const frame = drawing.extend({ frameId: frameIdSchema })
const revision = z.int().nonnegative()
const imported = z.strictObject({
  ...frameContentSchema.shape,
  id: frameIdSchema,
  revision,
})

// Raw responses bypass Start's 32 MiB serialized output limit.
function readFrames<T>(request: (options: T) => Promise<Response>) {
  return async (options: T): Promise<Frame[]> => (await request(options)).json()
}

const listFramesResponse = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(drawing)
  .handler(async ({ context, data }) =>
    Response.json(
      await listFrameRows(db, context.session.user.id, data.drawingId),
    ),
  )

export const listFrames = readFrames(listFramesResponse)

const frameHistoryResponse = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(frame)
  .handler(async ({ context, data }) =>
    Response.json(
      await frameHistoryRows(
        db,
        context.session.user.id,
        data.drawingId,
        data.frameId,
      ),
    ),
  )

export const frameHistory = readFrames(frameHistoryResponse)

export const saveFrame = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(frame.extend({ base: revision, content: frameContentSchema }))
  .handler(({ context, data }) =>
    saveFrameRow(db, context.session.user.id, data),
  )

const importFramesResponse = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    drawing.extend({ frames: z.array(imported).min(1).max(MAX_FRAMES) }),
  )
  .handler(async ({ context, data }) =>
    Response.json(await importFrameRows(db, context.session.user.id, data)),
  )

export const importFrames = readFrames(importFramesResponse)
