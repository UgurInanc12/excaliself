import { expect, it } from "vitest"
import {
  type Action,
  advance,
  checkFlow,
  type Frame,
  frameContentSchema,
} from "./model"

const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]
const jump: Action = {
  id: "go",
  label: "Next",
  selector: "button",
  kind: "continue",
  target: ids[1],
}
const cards: Frame[] = ids.map((id, i) => ({
  name: `Page ${i}`,
  id,
  revision: 1,
  html: "<button>Next</button>",
  css: "",
  width: 390,
  height: 768,
  actions: i === 0 ? [jump] : [],
}))
it("only accepts bounded declarative actions and unique ids", () => {
  const { id, revision, ...data } = cards[0]
  expect(frameContentSchema.safeParse(data).success).toBe(true)
  for (const actions of [
    [jump, jump],
    [{ ...jump, when: "x()" }],
    [{ ...jump, target: "external" }],
  ])
    expect(frameContentSchema.safeParse({ ...data, actions }).success).toBe(
      false,
    )
})
it("detects dead references, unreachable cards and closed paths", () => {
  const graph = [
    cards[0],
    { ...cards[1], actions: [{ ...jump, target: ids[0] }] },
    { ...cards[2], actions: [{ ...jump, target: crypto.randomUUID() }] },
  ]
  expect(checkFlow(graph, ids[0]).map((x) => x.reason)).toEqual(
    expect.arrayContaining(["missing", "unreachable", "cycle"]),
  )
})
it("routes conditional actions, edits and history without linear back arithmetic", () => {
  const start = { current: ids[0], history: [] as string[] }
  const edit = advance(start, [{ ...jump, kind: "edit" }], {})
  expect(edit?.current).toBe(ids[1])
  if (!edit) throw new Error("Edit did not open")
  expect(advance(edit, [jump], {})?.current).toBe(ids[0])
  const skip = advance(
    start,
    [
      jump,
      { ...jump, id: "skip", kind: "skip", when: "skip=yes", target: ids[2] },
    ],
    { skip: "yes" },
  )
  expect(skip?.current).toBe(ids[2])
  if (!skip) throw new Error("Skip did not open")
  expect(advance(skip, [{ ...jump, kind: "back" }], {})?.current).toBe(ids[0])
})
it("normalizes imported action destinations before routing", () => {
  const { id, revision, ...item } = cards[0]
  const data = frameContentSchema.parse({
    ...item,
    actions: [{ ...jump, target: ids[1].toUpperCase() }],
  })
  expect(advance({ current: id, history: [] }, data.actions, {})?.current).toBe(
    ids[1],
  )
})
