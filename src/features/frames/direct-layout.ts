import { randomInt } from "node:crypto"
import type { SceneElement } from "@/features/collab/protocol"
import { type ElementChange, planEdit } from "@/features/mcp/scene/edit"
import {
  baseElement,
  DEFAULT_STYLE,
  emitFreeText,
  newId,
} from "@/features/mcp/scene/elements"
import { FONT_SIZE, measureText, wrapText } from "@/features/mcp/scene/text"
import { readAnchor } from "./canvas-view"
import { HEADER } from "./cards"
import type { Frame } from "./model"

function endpoint(binding: unknown) {
  return (binding as { elementId?: string } | undefined)?.elementId
}

function metadata(e: SceneElement) {
  return e.customData as Record<string, unknown> | undefined
}

const NOTE_GAP = 24

export type Placement = {
  frameId: string
  x: number
  y: number
  width: number
  note?: string
}
export type Link = { from: string; to: string }

function unique(matches: SceneElement[]) {
  if (matches.length > 1) throw new Error("Ambiguous screen placement or note")
  return matches.at(0)
}

function differs(element: SceneElement, fields: Partial<SceneElement>) {
  return Object.entries(fields).some(([key, value]) => element[key] !== value)
}

function placeNote(
  scene: SceneElement[],
  patches: Map<string, Partial<SceneElement>>,
  id: string,
  { note, x, y, width }: Placement,
) {
  const prior = unique(
    scene.filter(
      (e) =>
        !e.isDeleted &&
        e.type === "text" &&
        !e.containerId &&
        metadata(e)?.screenNoteFor === id,
    ),
  )
  const original = note ?? prior?.originalText ?? prior?.text
  if (typeof original !== "string" || !original) return
  const fontSize =
    typeof prior?.fontSize === "number" ? prior.fontSize : FONT_SIZE
  const text = wrapText(original, fontSize, width)
  const { height } = measureText(text, fontSize)
  const top = y - height - NOTE_GAP
  if (prior) {
    const fields = { x, y: top, width, height, text, originalText: original }
    if (differs(prior, fields)) patches.set(prior.id, fields)
    return
  }
  scene.push({
    ...emitFreeText({
      id: newId(),
      skeleton: { type: "text", text: original },
      layout: { text, original, fontSize, width, height, autoResize: false },
      position: [x, top],
    }),
    customData: { screenNoteFor: id },
  })
}

export function layoutScreens(
  elements: readonly SceneElement[],
  frames: Frame[],
  placements: Placement[],
  links: Link[],
): SceneElement[] {
  const scene = [...elements]
  const patches = new Map<string, Partial<SceneElement>>()
  const ids = new Map<string, string>()
  const change: ElementChange[] = []
  for (const placement of placements) {
    const { frameId, x, y, width } = placement
    if (ids.has(frameId)) throw new Error("Duplicate placement")
    const frame = frames.find((f) => f.id === frameId)
    if (!frame) throw new Error("Missing frame")
    const old = unique(
      elements.filter(
        (e) =>
          !e.isDeleted &&
          typeof e.type === "string" &&
          readAnchor({ type: e.type, customData: metadata(e) })?.screenId ===
            frameId,
      ),
    )
    if (old?.type === "image")
      throw new Error(
        `Screen ${frameId} uses a legacy image anchor. Replace it with a rectangle before layout.`,
      )
    const id = old?.id ?? newId()
    ids.set(frameId, id)
    const box = {
      x,
      y,
      width,
      height: (width * (frame.height + HEADER)) / frame.width,
    }

    if (old) {
      if (differs(old, box)) change.push({ id, ...box })
      if (metadata(old)?.screenRevision !== frame.revision)
        patches.set(id, {
          customData: { ...metadata(old), screenRevision: frame.revision },
        })
    } else {
      scene.push({
        ...baseElement(
          id,
          "rectangle",
          box,
          {
            ...DEFAULT_STYLE,
            backgroundColor: "#ffffff",
            strokeColor: "#1864ab",
          },
          { roundness: null, boundElements: [] },
        ),
        roughness: 0,
        customData: { screenId: frameId, screenRevision: frame.revision },
      })
    }
    placeNote(scene, patches, id, placement)
  }

  const add: { type: "arrow"; from: string; to: string }[] = []
  for (const link of links) {
    const from = ids.get(link.from),
      to = ids.get(link.to)
    if (!from || !to || from === to) throw new Error("Invalid screen link")
    if (
      elements.some(
        (e) =>
          !e.isDeleted &&
          e.type === "arrow" &&
          endpoint(e.startBinding) === from &&
          endpoint(e.endBinding) === to,
      )
    )
      continue
    if (!add.some((a) => a.from === from && a.to === to))
      add.push({ type: "arrow", from, to })
  }

  if (!add.length && !change.length && !patches.size) return scene
  // The edit planner follows moved shapes with their bound arrows and labels.
  const planned = planEdit(scene, { add, change, remove: [] }).elements
  const changes = new Map(planned.map((e) => [e.id, e]))
  const result = scene.map((e) => {
    const updated = changes.get(e.id)
    changes.delete(e.id)
    const fields = patches.get(e.id)
    if (e.locked && (updated || fields))
      throw new Error("Cannot update a locked element")
    if (!fields) return updated ?? e
    const current = updated ?? {
      ...e,
      version: e.version + 1,
      versionNonce: randomInt(1, 2 ** 31),
      updated: Date.now(),
    }
    return { ...current, ...fields }
  })
  return [...result, ...changes.values()]
}
