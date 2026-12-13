import { expect, test } from "vitest"
import { flowCards } from "./cards"
import type { Frame } from "./model"

test("native card links are bound, with no screen source or field values in the scene", () => {
  const page: Frame = {
    id: crypto.randomUUID(),
    revision: 1,
    name: "Start",
    width: 390,
    height: 844,
    html: "sensitive source",
    css: "private css",
    actions: [],
  }
  const target = { ...page, name: "End", id: crypto.randomUUID() }
  page.actions = [
    {
      id: "one",
      kind: "skip",
      label: "Skip",
      selector: "#go",
      target: target.id,
    },
  ]
  const shapes = flowCards([page, target], 100, 200)
  const arrow = shapes.find((s) => s.type === "arrow")
  const rects = shapes.filter((s) => s.type === "rectangle")
  expect(rects).toHaveLength(2)
  expect(rects[0]).toMatchObject({
    width: 390,
    height: 892,
    customData: { screenId: page.id, screenRevision: 1 },
  })
  expect(rects[0]).not.toHaveProperty("label")
  expect(arrow?.start?.id).toBe(rects[0].id)
  expect(arrow?.end?.id).toBe(rects[1].id)
  expect(JSON.stringify(shapes)).not.toMatch(/sensitive source|private css|#go/)
})
test("dense imports skip global navigation, missing and self targets, keeping the local flow compact", () => {
  const frames: Frame[] = Array.from({ length: 58 }, (_, i) => ({
    id: crypto.randomUUID(),
    revision: 1,
    name: String(i),
    width: 1280,
    height: i === 0 ? 6000 : 1024,
    html: "",
    css: "",
    actions: [],
  }))
  for (const [i, f] of frames.entries()) {
    const action = {
      kind: "continue" as const,
      selector: "#go",
      label: "Next",
      id: "next",
    }
    f.actions = [
      { ...action, target: frames[i + 1]?.id ?? crypto.randomUUID() },
      { ...action, id: "global", target: frames[0].id, label: "Brand" },
      { ...action, id: "self", target: f.id },
      { ...action, id: "back", kind: "back", target: frames[i - 1]?.id },
    ]
  }
  const shapes = flowCards(frames, 0, 0)
  const boxes = shapes.filter((s) => s.type === "rectangle")
  expect(boxes).toHaveLength(58)
  expect(boxes[0].width).toBeCloseTo(1280 * 0.32)
  expect(boxes[0].height).toBeCloseTo(6048 * 0.32)
  expect(boxes[1].x - boxes[0].width).toBeCloseTo(400 * 0.32)
  expect(boxes[8].y - boxes[0].height).toBeCloseTo(280 * 0.32)
  expect(shapes.filter((s) => s.type === "arrow")).toHaveLength(57)
  expect(Math.max(...boxes.map((b) => b.x + b.width))).toBeLessThan(20000)
  expect(Math.max(...boxes.map((b) => b.y + b.height))).toBeLessThan(20000)
  for (const [i, b] of boxes.entries())
    for (const a of boxes.slice(0, i))
      expect(
        a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y,
      ).toBe(true)
})
