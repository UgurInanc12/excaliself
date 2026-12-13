import { expect, it } from "vitest"
import { focusView, project, readAnchor, routed } from "./canvas-view"

const view = { scrollX: 10, scrollY: 20, zoom: 0.5, width: 900, height: 600 }
const shape = {
  id: "a",
  x: 100,
  y: 120,
  width: 600,
  height: 440,
  angle: 0,
  opacity: 100,
  locked: false,
  screenId: "s",
  revision: 2,
}
it("projects the saved anchor exactly once, including zoom, scroll and viewport clipping", () => {
  expect(project(shape, view)).toMatchObject({
    left: 55,
    top: 70,
    width: 300,
    height: 220,
  })
  expect(project({ ...shape, x: 2400 }, view)).toBeNull()
  expect(
    project({ ...shape, angle: Math.PI / 2, x: -120 }, view),
  ).not.toBeNull()
})
it("focus keeps the destination visible and reserves the inspector", () => {
  const v = focusView(shape, view, 380)
  const loc = project(shape, { ...view, ...v })
  expect(loc).not.toBeNull()
  if (!loc) throw Error("missing target")
  expect(loc.left).toBeGreaterThan(0)
  expect(loc.left + loc.width).toBeLessThan(520)
})
it("ignores plain annotations, supports copies, and never derives source from scene metadata", () => {
  expect(readAnchor({ type: "rectangle", customData: {} })).toBeUndefined()
  expect(
    readAnchor({
      type: "rectangle",
      customData: { screenId: "s", screenRevision: 2, html: "not source" },
    }),
  ).toEqual({ screenId: "s", revision: 2 })
  expect(
    readAnchor({ type: "arrow", customData: { screenId: "s" } }),
  ).toBeUndefined()
})
it("chooses the clicked source even when the previous route was elsewhere", () => {
  const a = {
    id: "x",
    selector: "#skip",
    kind: "skip" as const,
    label: "Skip",
    target: "notice",
  }
  expect(
    routed({ current: "other", history: ["start"] }, "connect", [a], {}),
  ).toEqual(
    expect.objectContaining({ current: "notice", history: ["connect"] }),
  )
  expect(
    routed(
      { current: "connect", history: ["start"] },
      "connect",
      [{ ...a, kind: "back" }],
      {},
    )?.current,
  ).toBe("start")
})

it("zooms compact desktop anchors to a usable page without covering the bottom toolbar", () => {
  const small = { ...shape, width: 410, height: 343 }
  const next = focusView(small, { ...view, width: 1188, height: 918 }, 0, 1280)
  expect(next.zoom).toBeGreaterThan(1.7)
  const place = project(small, { ...view, width: 1188, height: 918, ...next })
  expect(place && place.height + place.top).toBeLessThan(805)
})
