import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types"
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types"
import { expect, test, vi } from "vitest"
import { flowCards } from "./cards"
import type { Frame } from "./model"

vi.hoisted(() => {
  HTMLCanvasElement.prototype.getContext = (() => ({
    measureText: (text: string) => ({ width: text.length * 9 }),
  })) as never
})

import {
  convertToExcalidrawElements,
  restoreElements,
} from "@excalidraw/excalidraw"
import { attachNote, placeScreens } from "./placement"

function screen(): Frame {
  return {
    id: crypto.randomUUID(),
    revision: 1,
    name: "Page",
    width: 390,
    height: 844,
    html: "secret",
    css: "",
    actions: [],
  }
}
function canvas(initial: readonly ExcalidrawElement[] = []) {
  let scene = initial
  const updateScene = vi.fn(
    ({ elements }: Parameters<ExcalidrawImperativeAPI["updateScene"]>[0]) => {
      if (elements) scene = elements
    },
  )
  const api = {
    getSceneElementsIncludingDeleted: () => scene,
    getSceneElements: () => scene.filter((e) => !e.isDeleted),
    getAppState: () => ({
      width: 1200,
      height: 800,
      zoom: { value: 1 },
      scrollX: 0,
      scrollY: 0,
      offsetTop: 0,
      offsetLeft: 0,
    }),
    updateScene,
  } as unknown as ExcalidrawImperativeAPI
  return { api, updateScene, read: () => scene }
}

test("a shortcut clears the intermediate screen and leaves space for branch labels", () => {
  const [start, end, middle] = Array.from({ length: 3 }, () => ({
    ...screen(),
    width: 1280,
    height: 1024,
  }))
  const next = {
    id: "next",
    label: "Set up profile",
    selector: "button",
    kind: "continue" as const,
    target: end.id,
  }
  start.actions = [
    next,
    { ...next, id: "skip", label: "Skip for now", target: middle.id },
  ]
  middle.actions = [{ ...next, id: "resume" }]
  const { api, read } = canvas()
  placeScreens(api, [start, end, middle])
  const [a, b, c] = read()
  const direct = read().find((e) => e.customData?.actionId === "next")
  if (direct?.type !== "arrow") throw new Error("Missing shortcut")
  expect(direct.startBinding?.elementId).toBe(a.id)
  expect(direct.endBinding?.elementId).toBe(b.id)
  const ys = direct.points.map(([, y]) => direct.y + y)
  expect(Math.min(...ys) > c.y + c.height || Math.max(...ys) < c.y).toBe(true)
  expect(c.x - a.x - a.width).toBeGreaterThanOrEqual(320)
  expect(b.x - c.x - c.width).toBeGreaterThanOrEqual(320)
})

test("a saved branch has native reciprocal bindings, labels and colors", () => {
  const { api, read } = canvas()
  const start = screen(),
    yes = screen(),
    no = screen()
  start.actions = [
    {
      id: "yes",
      label: "Accept",
      kind: "success",
      selector: "#yes",
      target: yes.id,
    },
    {
      id: "no",
      label: "Decline",
      kind: "error",
      selector: "#no",
      target: no.id,
    },
  ]
  placeScreens(api, [start, yes, no], { connections: true })
  const saved = restoreElements(JSON.parse(JSON.stringify(read())), null, {
    repairBindings: true,
  })
  expect(saved).toHaveLength(7)
  const arrows = saved.filter((e) => e.type === "arrow")
  expect(new Set(arrows.map((a) => a.strokeColor)).size).toBe(2)
  for (const action of start.actions) {
    const arrow = arrows.find((e) => e.customData?.actionId === action.id)
    if (arrow?.type !== "arrow") throw new Error("Missing arrow")
    for (const [id, binding] of [
      [start.id, arrow?.startBinding],
      [action.target, arrow?.endBinding],
    ] as const) {
      const rect = saved.find((e) => e.customData?.screenId === id)
      expect(binding?.elementId).toBe(rect?.id)
      expect(rect?.boundElements).toContainEqual({
        id: arrow?.id,
        type: "arrow",
      })
    }
    const label = saved.find(
      (e) => e.type === "text" && e.containerId === arrow?.id,
    )
    expect(label).toMatchObject({ originalText: action.label })
    expect(arrow?.boundElements).toContainEqual({ id: label?.id, type: "text" })
  }
})
test("refresh keeps moved and resized anchors, tombstones and user shapes, adding missing screens below", () => {
  const a = screen(),
    b = screen()
  const [box, gone] = convertToExcalidrawElements([
    { type: "rectangle", x: 40, y: 500, width: 100, height: 200 },
    { type: "ellipse", x: 0, y: 0 },
  ])
  const first = canvas([box, { ...gone, isDeleted: true }])
  placeScreens(first.api, [a])
  expect(first.read()[0]).toBe(box)
  expect(first.read()[2].y).toBeGreaterThan(700)
  const moved = { ...first.read()[2], x: 555, width: 600, height: 620 }
  const { api, read, updateScene } = canvas([box, first.read()[1], moved])
  a.revision++
  placeScreens(api, [a, b])
  expect(read()).toHaveLength(4)
  expect(read()[1].isDeleted).toBe(true)
  expect(read()[2]).toMatchObject({
    id: moved.id,
    x: 555,
    width: 600,
    height: 620,
    customData: { screenRevision: 2 },
  })
  expect(read()[2].version).toBeGreaterThan(moved.version)
  expect(read()[3].y).toBeGreaterThan(moved.y + 620)
  placeScreens(api, [a, b])
  expect(updateScene).toHaveBeenCalledTimes(1)
  placeScreens(api, [a, b], { fit: true })
  expect(updateScene).toHaveBeenLastCalledWith(
    expect.objectContaining({
      appState: expect.objectContaining({ zoom: expect.anything() }),
    }),
  )
})
test("crossing the dense threshold scales only new cards and keeps manual edits", () => {
  const frames = Array.from({ length: 13 }, screen)
  const first = canvas()
  placeScreens(first.api, frames.slice(0, 12))
  expect(first.read()[0].width).toBe(390)
  const moved = { ...first.read()[0], x: 700, y: 400, width: 620, height: 840 }
  const { api, read, updateScene } = canvas([moved, ...first.read().slice(1)])
  placeScreens(api, frames)
  placeScreens(api, frames)
  expect(read()[0]).toBe(moved)
  expect(read()[12].width).toBeCloseTo(390 * 0.32)
  expect(read()[12].height).toBeCloseTo(892 * 0.32)
  expect(updateScene).toHaveBeenCalledTimes(1)
})

test("connections can be added later with source-local action ids and no duplicate on refresh", () => {
  const a = screen(),
    b = screen(),
    c = screen()
  for (const source of [a, b])
    source.actions = [
      {
        id: "go",
        kind: "continue",
        target: c.id,
        label: "Continue",
        selector: ".go",
      },
    ]
  const { api, read, updateScene } = canvas()
  placeScreens(api, [a, c], { connections: false })
  expect(read()).toHaveLength(2)
  const ids = read().map((e) => e.id)
  placeScreens(api, [a, b, c], { connections: true })
  expect(read().filter((e) => e.type === "arrow")).toHaveLength(2)
  expect(read()[1].boundElements).toHaveLength(2)
  expect(
    read()
      .slice(0, 2)
      .map((e) => e.id),
  ).toEqual(ids)
  placeScreens(api, [a, b, c], { connections: true })
  expect(updateScene).toHaveBeenCalledTimes(2)
})
test("an attached note retains the anchor id and unrelated boxes through refresh", () => {
  const a = screen(),
    b = screen()
  const { api, read } = canvas()
  placeScreens(api, [a, b], { connections: false })
  const [first, second] = read()
  expect(attachNote(api, crypto.randomUUID(), "Missing")).toBe(false)
  expect(attachNote(api, b.id, "  ")).toBe(false)
  expect(attachNote(api, b.id, "Review this field")).toBe(true)
  expect(read()).toHaveLength(5)
  const [unrelated, anchor, note, arrow, label] = read()
  expect(unrelated).toBe(first)
  expect(anchor.id).toBe(second.id)
  expect(note.type).toBe("rectangle")
  for (const rect of [first, second])
    expect(
      note.x + note.width < rect.x ||
        note.y + note.height < rect.y ||
        note.y > rect.y + rect.height,
    ).toBe(true)
  expect(label).toMatchObject({
    type: "text",
    originalText: "Review this field",
    containerId: note.id,
  })
  expect(arrow).toMatchObject({
    type: "arrow",
    startBinding: { elementId: note.id },
    endBinding: { elementId: anchor.id },
  })
  expect(anchor.boundElements).toContainEqual({ id: arrow.id, type: "arrow" })
  b.actions = [
    {
      id: "go",
      target: a.id,
      kind: "continue",
      label: "Next",
      selector: ".go",
    },
  ]
  placeScreens(api, [a, b], { connections: true })
  expect(read()[1].boundElements).toHaveLength(2)
  expect(read()[3]).toBe(arrow)
  expect(read()[2]).toBe(note)
})

test("parallel choices keep distinct label positions and full text", () => {
  const a = screen(),
    b = screen()
  a.actions = ["Continue with the recommended settings", "Skip"].map(
    (label, i) => ({
      id: String(i),
      label,
      kind: i ? "skip" : "continue",
      target: b.id,
      selector: "button",
    }),
  )
  const { api, read } = canvas()
  placeScreens(api, [a, b], { connections: true })
  const labels = read().filter((e) => e.type === "text")
  expect(labels.map((l) => l.originalText)).toEqual(
    a.actions.map((a) => a.label),
  )
  expect(Math.abs(labels[0].y - labels[1].y)).toBeGreaterThan(30)
})
test("arrange frames the screens and their notes with room on both sides", () => {
  const [unrelated] = convertToExcalidrawElements([
    { type: "rectangle", x: 20000, y: 0, width: 500, height: 300 },
  ])
  const { api, read, updateScene } = canvas([unrelated])
  const frames = [screen(), screen()].map((f) => ({ ...f, width: 1280 }))
  placeScreens(api, frames)
  attachNote(api, frames[0].id, "Review this step")
  placeScreens(api, frames, { fit: true })
  const appState = updateScene.mock.lastCall?.[0].appState
  if (!appState?.zoom) throw new Error("Missing fit")
  const boxes = read()
    .slice(1)
    .filter((e) => e.type === "rectangle")
  const left = Math.min(...boxes.map((e) => e.x))
  const right = Math.max(...boxes.map((e) => e.x + e.width))
  expect(appState.zoom.value).toBeGreaterThan(0.2)
  expect((left + appState.scrollX) * appState.zoom.value).toBeGreaterThan(30)
  expect((right + appState.scrollX) * appState.zoom.value).toBeLessThan(1170)
})

test("long notes clear boxes below the proposed note position", () => {
  const a = screen()
  const first = canvas()
  placeScreens(first.api, [a])
  const obstacle = {
    ...first.read()[0],
    id: crypto.randomUUID(),
    customData: undefined,
    x: -450,
    y: 200,
  }
  const { api, read } = canvas([...first.read(), obstacle])
  attachNote(api, a.id, "Consider these changes. ".repeat(40))
  const note = read()[2]
  expect(
    note.x + note.width <= obstacle.x || note.y + note.height <= obstacle.y,
  ).toBe(true)
})

test("parallel links to a diagonally moved screen have different routes", () => {
  const a: Frame = {
    id: crypto.randomUUID(),
    revision: 1,
    name: "A",
    width: 500,
    height: 300,
    html: "",
    css: "",
    actions: [],
  }
  const b = { ...a, id: crypto.randomUUID() }
  a.actions = ["yes", "no"].map((id) => ({
    id,
    label: id,
    selector: id,
    target: b.id,
    kind: "continue",
  }))
  const scene = convertToExcalidrawElements(flowCards([a, b], 0, 0, [], false))
  const arrows = flowCards([a, b], 0, 0, [
    scene[0],
    { ...scene[1], y: 800 },
  ]).filter((s) => s.type === "arrow")
  expect(arrows[0].points).not.toEqual(arrows[1].points)
})
