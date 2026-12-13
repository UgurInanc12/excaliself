import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  getCommonBounds,
  newElementWith,
  zoomToFitBounds,
} from "@excalidraw/excalidraw"
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types"
import { connector, flowCards } from "./cards"
import type { Frame } from "./model"

// Convert with stand-ins for existing endpoints. Merge only new bindings and revisions back into the original scene.
function insert(
  api: ExcalidrawImperativeAPI,
  shapes: Parameters<typeof convertToExcalidrawElements>[0],
) {
  const scene = api.getSceneElementsIncludingDeleted()
  const converted = convertToExcalidrawElements(shapes, {
    regenerateIds: false,
  })
  const additions = new Map(converted.map((e) => [e.id, e]))
  const existing = scene.map((e) => {
    const anchor = additions.get(e.id)
    if (!anchor) return e
    additions.delete(e.id)
    const revision = anchor.customData?.screenRevision
    const bindings = anchor.boundElements
    if (!bindings?.length && e.customData?.screenRevision === revision) return e
    return newElementWith(e, {
      customData: { ...e.customData, screenRevision: revision },
      boundElements: [...(e.boundElements ?? []), ...(bindings ?? [])],
    })
  })
  if (additions.size || existing.some((e, i) => e !== scene[i]))
    api.updateScene({
      elements: [...existing, ...additions.values()],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    })
  return converted
}

export function placeScreens(
  api: ExcalidrawImperativeAPI,
  frames: Frame[],
  {
    fit = false,
    connections = true,
  }: { fit?: boolean; connections?: boolean } = {},
) {
  if (!frames.length) return
  const visible = api.getSceneElements()
  const [left, , , bottom] = getCommonBounds(visible)
  const shapes = flowCards(
    [...new Map(frames.map((f) => [f.id, f])).values()],
    visible.length ? left : 0,
    visible.length ? bottom + 240 : 0,
    visible,
    connections,
  )
  const placed = insert(api, shapes)
  if (!fit) return
  const anchors = new Set(
    placed.filter((e) => e.type === "rectangle").map((e) => e.id),
  )
  const noteIds = new Set<string>()
  for (const e of visible) {
    if (
      e.type === "arrow" &&
      !e.customData?.actionId &&
      e.startBinding &&
      e.endBinding &&
      anchors.has(e.endBinding.elementId)
    )
      noteIds.add(e.startBinding.elementId)
  }
  const notes = visible.filter(
    (e) =>
      e.type === "rectangle" &&
      !e.customData?.screenId &&
      noteIds.has(e.id) &&
      e.boundElements?.some((binding) => binding.type === "text"),
  )
  api.updateScene({
    appState: zoomToFitBounds({
      appState: api.getAppState(),
      bounds: getCommonBounds([...placed, ...notes]),
      canvasOffsets: { left: 48, right: 48, top: 88, bottom: 120 },
      fit: "contain",
    }).appState,
  })
}

export function attachNote(
  api: ExcalidrawImperativeAPI,
  screenId: string,
  text: string,
): boolean {
  const visible = api.getSceneElements()
  const anchor = visible.find(
    (e) => e.type === "rectangle" && e.customData?.screenId === screenId,
  )
  if (!anchor || !text.trim()) return false
  const { id, x, y, width, height, customData } = anchor
  const note = {
    type: "rectangle" as const,
    id: crypto.randomUUID(),
    width: 320,
    height: 140,
    x,
    y,
    backgroundColor: "#fff3bf",
    strokeColor: "#e67700",
    roughness: 0,
    label: { text, fontSize: 18, fontFamily: 2 as const },
  }
  // Excalidraw grows a text container to fit wrapped lines.
  const [measured] = convertToExcalidrawElements([note])
  note.height = measured.height
  note.width = measured.width
  note.x = x - note.width - 120
  const obstacles = visible
    .map((e) => getCommonBounds([e]))
    .sort((a, b) => b[2] - a[2])
  for (const [left, top, right, bottom] of obstacles) {
    if (
      right > note.x &&
      left < note.x + note.width &&
      bottom > y &&
      top < y + note.height
    )
      note.x = left - note.width - 120
  }
  insert(api, [
    { type: "rectangle", id, x, y, width, height, customData },
    note,
    { ...connector(note, anchor), strokeColor: note.strokeColor },
  ])
  return true
}
