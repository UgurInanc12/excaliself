import { type Action, advance, type Cursor } from "./model"

export type View = {
  scrollX: number
  scrollY: number
  width: number
  height: number
  zoom: number
}
export type Anchor = {
  id: string
  screenId: string
  revision: number
  x: number
  y: number
  width: number
  height: number
  angle: number
  opacity: number
  locked: boolean
}
export function readAnchor(element: {
  type: string
  customData?: Record<string, unknown> | null
}) {
  const id = element.customData?.screenId,
    rev = element.customData?.screenRevision
  if (
    !["rectangle", "image"].includes(element.type) ||
    typeof id !== "string" ||
    !id ||
    id.length > 128
  )
    return
  return { screenId: id, revision: typeof rev === "number" ? rev : 0 }
}
export function project(a: Anchor, v: View) {
  const left = (a.x + v.scrollX) * v.zoom,
    top = (a.y + v.scrollY) * v.zoom
  const width = a.width * v.zoom,
    height = a.height * v.zoom
  const c = Math.abs(Math.cos(a.angle)),
    s = Math.abs(Math.sin(a.angle))
  const dx = (width * c + height * s - width) / 2 + 48,
    dy = (height * c + width * s - height) / 2 + 48
  if (
    width < 2 ||
    height < 2 ||
    left - dx > v.width ||
    top - dy > v.height ||
    left + width + dx < 0 ||
    top + height + dy < 0
  )
    return null
  return { left, top, width, height }
}
export function focusView(a: Anchor, v: View, inset = 0, pageWidth = a.width) {
  const w = Math.max(160, v.width - inset),
    h = Math.max(120, v.height - 224)
  const ratio = a.width / pageWidth
  const zoom = Math.max(
    0.1,
    Math.min(
      8,
      1 / ratio,
      (w - 54) / a.width,
      h / Math.min(a.height, 1080 * ratio),
    ),
  )
  return {
    zoom,
    scrollX: (w / zoom - a.width) / 2 - a.x,
    scrollY: Math.max(96, (v.height - 32 - a.height * zoom) / 2) / zoom - a.y,
  }
}
export function routed(
  cursor: Cursor,
  source: string,
  candidates: Action[],
  values: Record<string, string>,
) {
  const state =
    cursor.current === source ? cursor : { current: source, history: [] }
  return (
    advance(state, candidates, values) ??
    (candidates.length === 1 &&
    candidates[0].kind === "back" &&
    !state.history.length &&
    candidates[0].target &&
    !candidates[0].when
      ? { current: candidates[0].target, history: [] }
      : undefined)
  )
}
