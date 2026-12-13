import type {
  ExcalidrawElement,
  ExcalidrawLinearElement,
} from "@excalidraw/excalidraw/element/types"
import { type Box, layoutGraph } from "@/features/mcp/scene/layout"
import type { Action, Frame } from "./model"

export const HEADER = 48
const colors = {
  continue: "#364fc7",
  skip: "#d9480f",
  success: "#087f5b",
  error: "#c92a2a",
  edit: "#862e9c",
  back: "#495057",
  return: "#0b7285",
}

export function connector(
  from: Box & { id: string },
  to: Box & { id: string },
  lane = 0,
  obstacles: Box[] = [],
) {
  const dx = to.x + to.width / 2 - from.x - from.width / 2
  const dy = to.y + to.height / 2 - from.y - from.height / 2
  function edge(box: Box, sign: number) {
    const ratio =
      Math.max(Math.abs(dx) / box.width, Math.abs(dy) / box.height) || 1
    return [
      box.x + box.width / 2 + (sign * dx) / (2 * ratio),
      box.y + box.height / 2 + (sign * dy) / (2 * ratio),
    ]
  }
  let [x, y] = edge(from, 1),
    [u, v] = edge(to, -1)
  const top = Math.max(from.y, to.y),
    bottom = Math.min(from.y + from.height, to.y + to.height)
  const left = Math.max(from.x, to.x),
    right = Math.min(from.x + from.width, to.x + to.width)
  if (top < bottom && left >= right) {
    x = dx > 0 ? from.x + from.width : from.x
    u = dx > 0 ? to.x : to.x + to.width
    const between = obstacles.filter(
      (box) =>
        box.x >= right &&
        box.x + box.width <= left &&
        box.y < bottom &&
        box.y + box.height > top,
    )
    const above = Math.min(bottom, ...between.map((box) => box.y))
    const below = Math.max(top, ...between.map((box) => box.y + box.height))
    const [low, high] =
      above - top > bottom - below ? [top, above] : [below, bottom]
    y = v =
      low < high
        ? (low + high) / 2 + lane * (high - low)
        : (top + bottom) / 2 + lane * (bottom - top)
  } else if (left < right && top >= bottom) {
    y = dy > 0 ? from.y + from.height : from.y
    v = dy > 0 ? to.y : to.y + to.height
    x = u = (left + right) / 2 + lane * (right - left)
  }
  const points: [number, number][] = [[0, 0]]
  if (lane && left >= right && top >= bottom) {
    const offset = (lane * 480) / Math.hypot(dx, dy)
    points.push([(u - x) / 2 - dy * offset, (v - y) / 2 + dx * offset])
  }
  points.push([u - x, v - y])
  return {
    type: "arrow" as const,
    x,
    y,
    points: points.map(
      (point) => point as ExcalidrawLinearElement["points"][number],
    ),
    start: { id: from.id },
    end: { id: to.id },
    roughness: 0,
  }
}

export function flowCards(
  frames: Frame[],
  left: number,
  top: number,
  scene: readonly ExcalidrawElement[] = [],
  connections = true,
) {
  const ids = new Set(frames.map((f) => f.id))
  const existing = new Map<string, ExcalidrawElement>()
  const linked = new Set<string>()
  for (const e of scene) {
    if (e.isDeleted) continue
    if (e.type === "rectangle" && ids.has(e.customData?.screenId))
      existing.set(e.customData?.screenId, e)
    if (e.type === "arrow" && e.customData?.actionId)
      linked.add(`${e.startBinding?.elementId}:${e.customData.actionId}`)
  }
  const missing = frames.filter((f) => !existing.has(f.id))
  const links = connections
    ? localLinks(frames, ids).filter(
        ({ from, action }) =>
          !linked.has(`${existing.get(from)?.id}:${action.id}`),
      )
    : []
  if (links.length > 512) throw new Error("Too many connections")
  const nodes = missing.map(({ id, width, height }) => ({
    id,
    width,
    height: height + HEADER,
    parent: null,
  }))
  const edges = links.filter(
    (e) => !existing.has(e.from) && !existing.has(e.to),
  )
  const dense = frames.length > 12
  const layout =
    dense || !edges.length
      ? grid(nodes, edges)
      : layoutGraph({
          nodes,
          edges: edges.map(({ from, to }) => ({
            from,
            to,
            label: { width: 320, height: 48 },
          })),
          clusters: [],
          direction: "LR",
        }).nodes
  const cards = frames.map((frame) => {
    const old = existing.get(frame.id)
    const scale = dense && !old ? 0.32 : 1
    const box = old ?? layout.get(frame.id)
    if (!box) throw new Error("Missing layout")
    return {
      type: "rectangle" as const,
      id: old?.id ?? crypto.randomUUID(),
      x: old ? old.x : left + box.x * scale,
      y: old ? old.y : top + box.y * scale,
      width: box.width * scale,
      height: box.height * scale,
      roughness: 0,
      backgroundColor: "#ffffff",
      strokeColor: "#1864ab",
      customData: { screenId: frame.id, screenRevision: frame.revision },
    }
  })
  const byId = new Map(cards.map((card) => [card.customData.screenId, card]))
  const arrows = links.map(({ from, to, action }) => {
    const source = byId.get(from),
      target = byId.get(to)
    if (!source || !target) throw new Error("Missing screen")
    const siblings = links.filter(
      (link) => link.from === from && link.to === to,
    )
    const lane =
      (siblings.findIndex((link) => link.action === action) + 1) /
        (siblings.length + 1) -
      0.5
    return {
      ...connector(source, target, lane, cards),
      strokeColor: colors[action.kind],
      label: { text: action.label, fontSize: 16, fontFamily: 2 as const },
      customData: { actionId: action.id },
    }
  })
  return [...cards, ...arrows]
}

type Link = { from: string; to: string; action: Action }
function localLinks(frames: Frame[], ids: Set<string>) {
  const sources = new Map<string, Set<string>>()
  const links: Link[] = []
  for (const { id, actions } of frames) {
    for (const action of actions) {
      const to = action.target
      if (
        !to ||
        to === id ||
        !ids.has(to) ||
        action.kind === "back" ||
        action.kind === "return" ||
        /^(home|back)$/i.test(action.label)
      )
        continue
      const incoming = sources.get(to) ?? new Set<string>()
      incoming.add(id)
      sources.set(to, incoming)
      links.push({ from: id, to, action })
    }
  }
  return links.filter(
    ({ to }) => (sources.get(to)?.size ?? 0) <= Math.max(3, frames.length / 2),
  )
}

// Follow the main path first and reverse alternate rows to keep consecutive steps adjacent.
function grid(
  nodes: { id: string; width: number; height: number }[],
  edges: Link[],
) {
  const remaining = new Map(nodes.map((node) => [node.id, node]))
  const boxes = new Map<string, Box>()
  const columns = Math.ceil(Math.sqrt(nodes.length))
  const pitch = Math.max(0, ...nodes.map((node) => node.width)) + 400
  let y = 0,
    rowHeight = 0
  for (const root of nodes) {
    const stack = [root.id]
    while (stack.length) {
      const id = stack.pop()
      if (!id) break
      const node = remaining.get(id)
      if (!node) continue
      remaining.delete(id)
      const col = boxes.size % columns,
        row = Math.floor(boxes.size / columns)
      if (!col && row) {
        y += rowHeight + 280
        rowHeight = 0
      }
      const x = (row % 2 ? columns - col - 1 : col) * pitch
      boxes.set(id, { x, y, width: node.width, height: node.height })
      rowHeight = Math.max(rowHeight, node.height)
      for (const edge of edges.filter((e) => e.from === id).reverse())
        stack.push(edge.to)
    }
  }
  return boxes
}
