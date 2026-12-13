import { expect, test } from "vitest"
import { layoutScreens } from "./direct-layout"

const frame = {
  id: "a",
  revision: 3,
  width: 800,
  height: 600,
  name: "Home",
  html: "",
  css: "",
  actions: [],
}
const a = { frameId: "a", x: -40, y: 120, width: 400, note: "Start here" }
const other = { id: "other", version: 1, versionNonce: 2, locked: true }

test("places a scaled screen with editable text above it, without duplicating on retry", () => {
  const scene = layoutScreens([other], [frame], [a], [])
  expect(scene).toHaveLength(3)
  expect(scene[0]).toBe(other)
  expect(scene[1]).toMatchObject({
    type: "rectangle",
    x: -40,
    y: 120,
    width: 400,
    height: 324,
    customData: { screenId: "a", screenRevision: 3 },
  })
  expect(scene[2]).toMatchObject({
    type: "text",
    text: a.note,
    locked: false,
    containerId: null,
  })
  expect(Number(scene[2].y) + Number(scene[2].height)).toBeLessThan(a.y)
  const retry = layoutScreens(scene, [frame], [a], [])
  expect(retry).toHaveLength(scene.length)
  for (const [i, element] of scene.entries()) expect(retry[i]).toBe(element)
})
const frames = [frame, { ...frame, id: "b" }]
const b = { frameId: "b", x: 800, y: 120, width: 400 }
const link = { from: "a", to: "b" }

test("binds a directed arrow once at both ends", () => {
  const scene = layoutScreens([], frames, [a, b], [link, link])
  expect(scene).toHaveLength(4)
  const [source, , target, arrow] = scene
  expect(arrow).toMatchObject({
    type: "arrow",
    startBinding: { elementId: source.id },
    endBinding: { elementId: target.id },
  })
  for (const endpoint of [source, target])
    expect(endpoint.boundElements).toEqual([{ type: "arrow", id: arrow.id }])
  const retry = layoutScreens(scene, frames, [a, b], [link])
  expect(retry).toHaveLength(4)
  for (const [i, element] of scene.entries()) expect(retry[i]).toBe(element)
})
test("moves an existing placement, carrying the note and rerouting its arrow without mutating input", () => {
  const scene = layoutScreens([other], frames, [a, b], [link])
  const before = structuredClone(scene)
  const move = { ...a, x: 10, y: 440, width: 200, note: undefined }
  const updated = layoutScreens(scene, [{ ...frame, revision: 4 }], [move], [])
  expect(updated.map((e) => e.id)).toEqual(scene.map((e) => e.id))
  expect(updated[1]).toMatchObject({
    x: 10,
    y: 440,
    height: 162,
    width: 200,
    version: scene[1].version + 1,
    customData: { screenRevision: 4 },
  })
  expect(updated[2]).toMatchObject({ x: 10, text: a.note, width: 200 })
  expect(Number(updated[2].y)).toBeGreaterThan(a.y)
  expect(updated[4].points).not.toEqual(scene[4].points)
  expect(updated[3]).toBe(scene[3])
  expect(updated[0]).toBe(other)
  expect(scene).toEqual(before)
})
test.each([0, 1, 3])(
  "rejects changes touching locked scene element %i",
  (index) => {
    const scene = layoutScreens([], frames, [a, b], [link])
    scene[index].locked = true
    expect(() => layoutScreens(scene, frames, [{ ...a, x: 24 }], [])).toThrow(
      /locked/i,
    )
  },
)
test("requires an unambiguous live placement and known frame", () => {
  const [screen] = layoutScreens([], frames, [a], [])
  const copy = { ...screen, id: "copy" }
  expect(() => layoutScreens([screen, copy], frames, [a], [])).toThrow(
    /ambiguous/i,
  )
  expect(() => layoutScreens([], frames, [a, a], [])).toThrow(/duplicate/i)
  expect(() => layoutScreens([], [], [a], [])).toThrow(/missing frame/i)
  expect(() => layoutScreens([], frames, [a], [link])).toThrow(/link/i)
  const deleted = { ...copy, isDeleted: true }
  expect(layoutScreens([screen, deleted], frames, [a], [])[1]).toBe(deleted)
})
const image = {
  id: "legacy",
  type: "image",
  version: 1,
  versionNonce: 2,
  customData: { screenId: frame.id },
}

test("rejects a legacy image anchor without changing the scene", () => {
  const scene = [image]
  const before = structuredClone(scene)
  expect(() => layoutScreens(scene, frames, [a], [])).toThrow(/image anchor/i)
  expect(scene).toEqual(before)
})

test("rejects image and rectangle anchors for the same screen as ambiguous", () => {
  const [screen] = layoutScreens([], frames, [a], [])
  expect(() => layoutScreens([image, screen], frames, [a], [])).toThrow(
    /ambiguous/i,
  )
})

test("ignores a deleted image anchor on placement and retry", () => {
  const deleted = { ...image, isDeleted: true }
  const scene = layoutScreens([deleted], frames, [a], [])
  expect(scene[0]).toBe(deleted)
  expect(scene[1]).toMatchObject({
    type: "rectangle",
    customData: image.customData,
  })
  expect(layoutScreens(scene, frames, [a], [])).toEqual(scene)
})

test("does not overwrite ambiguous notes", () => {
  const [screen, note] = layoutScreens([], frames, [a], [])
  expect(() =>
    layoutScreens(
      [screen, note, { ...note, id: "copy" }],
      frames,
      [{ ...a, note: "Updated" }],
      [],
    ),
  ).toThrow(/ambiguous/i)
})
