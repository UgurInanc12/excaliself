import { expect, test, vi } from "vitest"
import type { SceneElement } from "./protocol"
import {
  closeAllRooms,
  createRoomRegistry,
  editTeamRoom,
  joinRoom,
  leaveRoom,
  MAX_ROOM_ELEMENTS,
  receiveFromPeer,
  terminateRoom,
} from "./room-session"
import type { StoredScene } from "./scene-store"

const element = (id: string): SceneElement => ({
  id,
  version: 1,
  versionNonce: 1,
})
const team = (): StoredScene => ({
  elements: [element("old")],
  readable: true,
  access: { space: "team", createdBy: "member" },
})
const append = (id: string) => (elements: readonly SceneElement[]) => [
  ...elements,
  element(id),
]

test("a closed Team drawing persists the complete scene and releases the Room", async () => {
  const stored = team()
  const registry = createRoomRegistry(
    async () => stored,
    async (_, elements) => {
      stored.elements = elements
    },
  )
  await editTeamRoom(registry, "r", append("new"))
  expect(stored.elements).toEqual([element("old"), element("new")])
  expect(registry.rooms.size).toBe(0)
})

test.each(["private", "missing", "unreadable"])(
  "rejects a %s drawing before the callback",
  async (kind) => {
    const stored = team()
    if (kind === "private")
      stored.access = { space: "private", createdBy: "member" }
    if (kind === "missing") stored.access = null
    if (kind === "unreadable") stored.readable = false
    const edit = vi.fn(append("new"))
    const save = vi.fn(async () => {})
    const registry = createRoomRegistry(async () => stored, save)
    await expect(editTeamRoom(registry, "r", edit)).rejects.toThrow()
    expect(edit).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    expect(registry.rooms.size).toBe(0)
  },
)

const peer = (id: string) => ({
  id,
  bufferedAmount: 0,
  send: vi.fn(),
  publish: vi.fn(),
  subscribe: vi.fn(),
  close: vi.fn(),
})
const guest = {
  userId: null,
  displayName: null,
  image: null,
  sessionId: null,
  canEdit: true,
}

test("all seats get only changed references and additions, preserving unsaved strokes", async () => {
  const save = vi.fn(async () => {})
  const registry = createRoomRegistry(async () => team(), save)
  const a = peer("a")
  const b = peer("b")
  await joinRoom(registry, "r", a, guest)
  await joinRoom(registry, "r", b, { ...guest, canEdit: false })
  const stroke = element("stroke")
  await receiveFromPeer(
    registry,
    "r",
    a,
    JSON.stringify({ type: "SCENE_UPDATE", payload: { elements: [stroke] } }),
  )
  const moved = { ...element("old"), version: 2, x: 42 }
  await editTeamRoom(registry, "r", (elements) => [
    ...elements.map((el) => (el.id === moved.id ? moved : el)),
    element("new"),
  ])
  expect(save).toHaveBeenCalledWith("r", [stroke, moved, element("new")])
  for (const seat of [a, b])
    expect(seat.send).toHaveBeenLastCalledWith({
      type: "SCENE_UPDATE",
      payload: { elements: [moved, element("new")] },
    })
  await terminateRoom(registry, "r")
})

test.each(["dropped", "duplicate", "oversized", "version jump"])(
  "refuses %s scenes without a write",
  async (kind) => {
    const save = vi.fn(async () => {})
    const registry = createRoomRegistry(async () => team(), save)
    await expect(
      editTeamRoom(registry, "r", (els) => {
        if (kind === "dropped") return [element("other")]
        if (kind === "duplicate") return [...els, element("old")]
        if (kind === "version jump")
          return [{ ...element("old"), version: 2 ** 25 }]
        return [
          ...els,
          ...Array.from({ length: MAX_ROOM_ELEMENTS }, (_, i) =>
            element(String(i)),
          ),
        ]
      }),
    ).rejects.toThrow()
    expect(save).not.toHaveBeenCalled()
    expect(registry.rooms.size).toBe(0)
  },
)

test("a failed save rejects the caller without poisoning the retry chain", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  const save = vi
    .fn(async () => {})
    .mockRejectedValueOnce(new Error("query parameters"))
  const registry = createRoomRegistry(async () => team(), save)
  try {
    await expect(editTeamRoom(registry, "r", append("first"))).rejects.toThrow(
      /save/i,
    )
    await editTeamRoom(registry, "r", append("second"))
    expect(save).toHaveBeenLastCalledWith("r", [
      element("old"),
      element("first"),
      element("second"),
    ])
    expect(registry.rooms.size).toBe(0)
  } finally {
    log.mockRestore()
    await closeAllRooms(registry)
  }
})

test("a throwing edit cannot evict another editor sharing its load", async () => {
  const save = vi.fn(async () => {})
  const registry = createRoomRegistry(async () => team(), save)
  const failed = editTeamRoom(registry, "r", () => {
    throw new Error("invalid layout")
  })
  const valid = editTeamRoom(registry, "r", append("valid"))
  await expect(failed).rejects.toThrow("invalid layout")
  await valid
  expect(save).toHaveBeenCalledWith("r", [element("old"), element("valid")])
  expect(registry.rooms.size).toBe(0)
})

function gate() {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  return { held, release }
}

test("termination drains earlier edits and refuses late ones, as does shutdown", async () => {
  const started = gate()
  const write = gate()
  const registry = createRoomRegistry(
    async () => team(),
    async () => {
      started.release()
      await write.held
    },
  )
  const first = editTeamRoom(registry, "r", append("first"))
  const ending = terminateRoom(registry, "r")
  await started.held
  const late = vi.fn(append("late"))
  const rejected = expect(editTeamRoom(registry, "r", late)).rejects.toThrow()
  write.release()
  await Promise.all([first, ending, rejected])
  await closeAllRooms(registry)
  await expect(editTeamRoom(registry, "r", late)).rejects.toThrow()
  expect(late).not.toHaveBeenCalled()
  expect(registry.rooms.size).toBe(0)
})

test("concurrent edits queue behind the last leave and retain the same Room until durable", async () => {
  const started = gate()
  const write = gate()
  const load = vi.fn(async () => team())
  const save = vi
    .fn(async () => {})
    .mockImplementationOnce(async () => {
      started.release()
      await write.held
    })
  const registry = createRoomRegistry(load, save)
  const a = peer("a")
  await joinRoom(registry, "r", a, guest)
  const stroke = element("stroke")
  await receiveFromPeer(
    registry,
    "r",
    a,
    JSON.stringify({ type: "SCENE_UPDATE", payload: { elements: [stroke] } }),
  )
  const leaving = leaveRoom(registry, "r", a)
  await started.held
  const first = editTeamRoom(registry, "r", append("first"))
  const second = editTeamRoom(registry, "r", append("second"))
  await joinRoom(registry, "r", a, guest)
  expect(save).toHaveBeenCalledTimes(1)
  write.release()
  await Promise.all([leaving, first, second])
  expect(load).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenLastCalledWith("r", [
    stroke,
    element("old"),
    element("first"),
    element("second"),
  ])
  await leaveRoom(registry, "r", a)
  expect(registry.rooms.size).toBe(0)
})

test("unchanged references in the same order do not trigger a write", async () => {
  const save = vi.fn(async () => {})
  const registry = createRoomRegistry(async () => team(), save)
  await editTeamRoom(registry, "r", (elements) => [...elements])
  expect(save).not.toHaveBeenCalled()
  expect(registry.rooms.size).toBe(0)
})
