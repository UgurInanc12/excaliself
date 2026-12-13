import {
  createBrowserHistory,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { useState } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import type { Frame } from "./model"
import { Studio } from "./Studio"

const api = vi.hoisted(() => ({
  listFrames: vi.fn(),
  saveFrame: vi.fn(),
  frameHistory: vi.fn(),
  importFrames: vi.fn(),
}))
vi.mock("./server", () => api)
const first: Frame = {
  id: crypto.randomUUID(),
  revision: 3,
  name: "Start",
  width: 390,
  height: 844,
  html: "<p>First</p>",
  css: "",
  actions: [],
}
const end = { ...first, id: crypto.randomUUID(), name: "Done" }
const props = {
  drawingId: crypto.randomUUID(),
  onClose: vi.fn(),
  onNote: vi.fn(() => true),
  onFocus: vi.fn(),
  onDraft: vi.fn(),
  onSaved: vi.fn(),
  onLoaded: vi.fn(),
  onPlace: vi.fn(),
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal("scrollTo", vi.fn())
  props.drawingId = crypto.randomUUID()
  api.listFrames.mockResolvedValue([first, end])
  api.saveFrame.mockImplementation(async ({ data }) => ({
    ...data.content,
    id: data.frameId,
    revision: data.base + 1,
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }))
}
function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
function mount({
  member = "member",
  drawingId = props.drawingId,
  initialId,
  history = createMemoryHistory(),
}: {
  member?: string
  drawingId?: string
  initialId?: string
  history?: ReturnType<typeof createBrowserHistory>
} = {}) {
  const root = createRootRoute()
  const app = createRoute({
    getParentRoute: () => root,
    id: "_app",
    loader: () => ({ session: { user: { id: member } } }),
  })
  const editor = createRoute({
    getParentRoute: () => app,
    path: "/edit",
    component: function Fixture() {
      const [id, setId] = useState(initialId)
      return (
        <>
          <button type="button" onClick={() => setId(first.id)}>
            Open Start
          </button>
          <button type="button" onClick={() => setId(end.id)}>
            Open Done
          </button>
          <Studio
            {...props}
            drawingId={drawingId}
            initialId={id}
            onDraft={(frame) => props.onDraft(frame)}
          />
        </>
      )
    },
  })
  const home = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => <div>Home</div>,
  })
  history.replace("/")
  history.push("/edit")
  const router = createRouter({
    routeTree: root.addChildren([app.addChildren([editor]), home]),
    history,
  })
  const view = render(<RouterProvider router={router} />)
  return () => {
    view.unmount()
    history.destroy()
  }
}

it("cancels browser Back without losing edits and allows confirmed Back", async () => {
  const unmount = mount({ history: createBrowserHistory() })
  await screen.findByLabelText("HTML")
  change("HTML", "draft")
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false)
  window.history.back()
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(window.location.pathname).toBe("/edit"))
  expect(screen.getByDisplayValue("draft")).toBeTruthy()
  confirm.mockReturnValue(true)
  window.history.back()
  await screen.findByText("Home")
  expect(confirm).toHaveBeenCalledTimes(2)
  unmount()
  await open()
  expect(screen.getByLabelText<HTMLTextAreaElement>("HTML").value).toBe(
    first.html,
  )
})

it("recovers after forced unmount only for the same member and drawing", async () => {
  const unmount = mount()
  await screen.findByLabelText("HTML")
  change("HTML", "private draft")
  unmount()
  expect(props.onDraft).toHaveBeenLastCalledWith(null)

  for (const scope of [
    { member: "other" },
    { drawingId: crypto.randomUUID() },
  ]) {
    const leave = mount(scope)
    await screen.findByDisplayValue(first.html)
    expect(screen.queryByDisplayValue("private draft")).toBeNull()
    leave()
  }
  api.listFrames.mockResolvedValue([
    { ...first, revision: 4, html: "remote" },
    end,
  ])
  mount({ initialId: end.id })
  await screen.findByDisplayValue("private draft")
  expect(screen.getByText("Unsaved changes")).toBeTruthy()
  click("Save")
  expect(api.saveFrame.mock.calls[0][0].data).toMatchObject({
    frameId: first.id,
    base: 3,
  })
})

it.each(["Discard changes", "Close", "Save"])(
  "does not restore a draft after %s",
  async (action) => {
    const unmount = mount()
    await screen.findByLabelText("HTML")
    change("HTML", "draft")
    vi.spyOn(window, "confirm").mockReturnValue(true)
    click(action)
    if (action === "Save") await screen.findByText("Revision 4")
    unmount()
    await open()
    expect(screen.getByLabelText<HTMLTextAreaElement>("HTML").value).toBe(
      first.html,
    )
  },
)

it("keeps recovery available when loading after a remount needs a retry", async () => {
  const unmount = mount()
  await screen.findByLabelText("HTML")
  change("HTML", "retry draft")
  unmount()
  api.listFrames.mockRejectedValueOnce(new Error("Offline"))
  mount()
  await screen.findByRole("alert")
  click(/Reload/)
  await screen.findByDisplayValue("retry draft")
  expect(props.onLoaded).toHaveBeenLastCalledWith([first, end])
  expect(props.onSaved).not.toHaveBeenCalled()
})

async function open() {
  mount()
  expect(
    (await screen.findByLabelText<HTMLInputElement>("Screen name")).value,
  ).toBe("Start")
}

it("publishes drafts as data and saves only content against the displayed revision", async () => {
  await open()
  const html = "<script>test()</script>"
  change("HTML", html)
  click(/Tablet/)
  expect(props.onDraft).toHaveBeenLastCalledWith({
    ...first,
    html,
    width: 768,
    height: 1024,
  })
  expect(document.querySelector("script")).toBeNull()
  click("Save")
  await waitFor(() =>
    expect(api.saveFrame).toHaveBeenCalledWith({
      data: {
        drawingId: props.drawingId,
        frameId: first.id,
        base: 3,
        content: {
          name: "Start",
          html,
          css: "",
          actions: [],
          width: 768,
          height: 1024,
        },
      },
    }),
  )
  await waitFor(() => expect(props.onDraft).toHaveBeenLastCalledWith(null))
  click("Place on canvas")
  expect(props.onPlace).toHaveBeenCalledWith(
    expect.objectContaining({ revision: 4, html }),
  )
  expect(props.onSaved).toHaveBeenCalledExactlyOnceWith([
    { ...first, html, width: 768, height: 1024, revision: 4 },
  ])
})

it("keeps the draft on conflict or canceled close, then saves a copy at base zero", async () => {
  await open()
  change("Screen name", "Changed")
  vi.spyOn(window, "confirm").mockReturnValue(false)
  click("Close")
  expect(props.onClose).not.toHaveBeenCalled()
  api.saveFrame.mockRejectedValueOnce(new Error("Stale frame revision"))
  click("Save")
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Screen changed",
  )
  expect(props.onSaved).not.toHaveBeenCalled()
  click("Duplicate")
  click("Save")
  await screen.findByText("Revision 1")
  expect(api.saveFrame.mock.calls[1][0].data).toMatchObject({
    base: 0,
    frameId: expect.not.stringMatching(first.id),
    content: { name: "Copy of Changed" },
  })
})
it("refreshes the saved screens without losing a conflicting draft", async () => {
  await open()
  change("HTML", "Local edits")
  api.saveFrame.mockRejectedValueOnce(new Error("Stale frame revision"))
  click("Save")
  await screen.findByRole("alert")
  const latest = { ...first, revision: 4, html: "Remote edits" }
  api.listFrames.mockResolvedValueOnce([latest, end])
  vi.spyOn(window, "confirm").mockReturnValue(true)
  click(/Reload/)
  await waitFor(() => expect(api.listFrames).toHaveBeenCalledTimes(2))
  expect(
    (await screen.findByLabelText<HTMLTextAreaElement>("HTML")).value,
  ).toBe("Local edits")
  expect(props.onLoaded).toHaveBeenLastCalledWith([latest, end])
  expect(props.onSaved).not.toHaveBeenCalled()
})
it("restores a history entry as a new revision, never as the old base", async () => {
  api.frameHistory.mockResolvedValue([
    first,
    { ...first, revision: 1, html: "old" },
  ])
  await open()
  click("History")
  fireEvent.click(
    await screen.findByRole("button", { name: "Restore as draft" }),
  )
  expect(screen.getByDisplayValue("old")).toBeTruthy()
  click("Save")
  await screen.findByText("Revision 4")
  expect(api.saveFrame.mock.calls[0][0].data.base).toBe(3)
})

it("requires a destination and publishes only the saved action row", async () => {
  await open()
  change("HTML", '<button data-action="next">Next</button>')
  click("Connect")
  click("Add action")
  change("Action name", "Next")
  change("CSS selector", '[data-action="next"]')
  change("Condition (blank for fallback)", "plan=gold")
  click("Save")
  expect(api.saveFrame).not.toHaveBeenCalled()
  expect(screen.getByRole("alert").textContent).toContain("destination")
  change("Destination", end.id)
  click("Save")
  await screen.findByText("Revision 4")
  const [[frame]] = props.onSaved.mock.calls[0]
  expect(props.onSaved).toHaveBeenCalledExactlyOnceWith([frame])
  expect(frame.actions).toEqual([
    {
      id: expect.any(String),
      label: "Next",
      kind: "continue",
      selector: '[data-action="next"]',
      target: end.id,
      when: "plan=gold",
    },
  ])
})
function upload(name: string, text: string) {
  fireEvent.change(screen.getByLabelText("Import HTML or JSON"), {
    target: { files: [new File([text], name)] },
  })
}
it("imports JSON atomically without overwriting on conflict", async () => {
  await open()
  click("Files")
  const frames = [{ ...first, name: "Other" }, end]
  api.importFrames.mockRejectedValueOnce(new Error("Frame import conflict"))
  upload("demo.json", JSON.stringify(frames))
  await screen.findByRole("alert")
  expect(api.importFrames).toHaveBeenCalledExactlyOnceWith({
    data: { drawingId: props.drawingId, frames },
  })
  expect(api.saveFrame).not.toHaveBeenCalled()
  expect(screen.getByLabelText<HTMLInputElement>("Screen name").value).toBe(
    "Start",
  )
  expect(props.onSaved).not.toHaveBeenCalled()
  api.importFrames.mockResolvedValue(frames)
  upload("demo.json", JSON.stringify(frames))
  await screen.findByDisplayValue("<p>First</p>")
  expect(props.onSaved).toHaveBeenCalledExactlyOnceWith(frames)
  expect(
    screen.getByLabelText<HTMLSelectElement>("Screens").options.length,
  ).toBe(2)
})
it("limits imported content bytes without counting the exported envelope", async () => {
  await open()
  click("Files")
  const { id, revision, ...content } = first
  content.html = "a".repeat(1500000)
  const bytes = new TextEncoder().encode(JSON.stringify(content)).length
  const css = "x".repeat(1572864 - bytes)
  const frame = { ...content, css, id, revision }
  api.importFrames.mockResolvedValue([first])
  upload("large.json", JSON.stringify([{ ...frame, css: `${css}x` }]))
  await screen.findByRole("alert")
  expect(api.importFrames).not.toHaveBeenCalled()
  upload("exact.json", JSON.stringify([frame]))
  await waitFor(() => expect(api.importFrames).toHaveBeenCalledTimes(1))
  expect(props.onSaved).toHaveBeenCalledWith([first])
})
it("opens HTML locally as an unsaved draft", async () => {
  await open()
  click("Files")
  upload("demo.html", "<p>Hi</p>")
  await screen.findByDisplayValue("<p>Hi</p>")
  expect(api.saveFrame).not.toHaveBeenCalled()
  expect(screen.getByText("Unsaved changes")).toBeTruthy()
})

it("keeps partial numeric input while typing custom dimensions", async () => {
  await open()
  change("Width", "3")
  expect(screen.getByLabelText<HTMLInputElement>("Width").value).toBe("3")
  change("Width", "340")
  expect(props.onDraft).toHaveBeenLastCalledWith({ ...first, width: 340 })
})
it("warns before abandoning a duplicate", async () => {
  await open()
  click("Duplicate")
  vi.spyOn(window, "confirm").mockReturnValue(false)
  click("Close")
  expect(props.onClose).not.toHaveBeenCalled()
})
it("downloads a script-free HTML preview and portable JSON", async () => {
  api.listFrames.mockResolvedValue([
    { ...first, html: "<script>test()</script><b>Hi</b>" },
  ])
  await open()
  click("Files")
  const downloads: Blob[] = []
  vi.stubGlobal("URL", {
    createObjectURL: (blob: Blob) => {
      downloads.push(blob)
      return "blob:x"
    },
    revokeObjectURL: vi.fn(),
  })
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
  click("Download HTML")
  click("Export all as JSON")
  const read = (file: Blob) =>
    new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.readAsText(file)
    })
  const html = await read(downloads[0])
  expect(html).toContain("<b>Hi</b>")
  expect(html).not.toContain("<script>")
  expect(JSON.parse(String(await read(downloads[1])))[0].id).toBe(first.id)
})
it("does not substitute an unrelated screen for a missing initial id", async () => {
  mount({ initialId: crypto.randomUUID() })
  await screen.findByRole("alert")
  expect(screen.queryByDisplayValue("<p>First</p>")).toBeNull()
})
it("places existing screens without opening a second canvas", async () => {
  await open()
  expect(
    screen.getByRole("complementary", { name: "HTML screens" }),
  ).toBeTruthy()
  expect(document.querySelector("dialog, iframe")).toBeNull()
  expect(screen.queryByRole("button", { name: "Play" })).toBeNull()
  click("Place on canvas")
  expect(props.onPlace).toHaveBeenCalledWith(first)
  expect(props.onSaved).not.toHaveBeenCalled()
})

it("keeps editor shortcuts local and clears a discarded draft", async () => {
  await open()
  expect(props.onDraft).not.toHaveBeenCalled()
  const listener = vi.fn()
  document.addEventListener("keydown", listener)
  document.addEventListener("keyup", listener)
  const input = screen.getByLabelText("HTML")
  fireEvent.keyDown(input, { key: "Delete" })
  fireEvent.keyUp(input, { key: "Delete" })
  document.removeEventListener("keydown", listener)
  document.removeEventListener("keyup", listener)
  expect(listener).not.toHaveBeenCalled()
  click("CSS")
  change("CSS", "b{color:red}")
  click("HTML screens")
  expect(screen.queryByRole("textbox", { name: "CSS" })).toBeNull()
  click("HTML screens")
  expect(screen.getByDisplayValue("b{color:red}")).toBeTruthy()
  expect(props.onDraft).toHaveBeenCalledExactlyOnceWith({
    ...first,
    css: "b{color:red}",
  })
  vi.spyOn(window, "confirm").mockReturnValue(true)
  click("Discard changes")
  expect(props.onDraft).toHaveBeenLastCalledWith(null)
})

it("focuses selected screens and guards changes requested by the canvas", async () => {
  await open()
  change("Screens", end.id)
  expect(props.onFocus).toHaveBeenCalledWith(end)
  change("HTML", "draft")
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false)
  click("Open Start")
  expect(confirm).toHaveBeenCalledOnce()
  expect(props.onDraft).toHaveBeenCalledTimes(1)
  expect(screen.getByDisplayValue("draft")).toBeTruthy()
  click("Open Done")
  confirm.mockReturnValue(true)
  click("Open Start")
  expect(screen.getByLabelText<HTMLInputElement>("Screen name").value).toBe(
    "Start",
  )
  expect(props.onDraft).toHaveBeenLastCalledWith(null)
})
it("keeps a failed note intact for retry until placement succeeds", async () => {
  await open()
  click("Note")
  const input = screen.getByLabelText<HTMLTextAreaElement>("Explanation")
  change("Explanation", "  Try again  ")
  props.onNote.mockReturnValueOnce(false)
  click("Add note with arrow")
  expect(input.value).toBe("  Try again  ")
  click("Add note with arrow")
  expect(props.onNote).toHaveBeenCalledTimes(2)
  expect(props.onNote).toHaveBeenLastCalledWith(first, "Try again")
  expect(input.value).toBe("")
})

it("attaches a short explanation to a saved screen only", async () => {
  await open()
  click("Note")
  const input = screen.getByLabelText<HTMLTextAreaElement>("Explanation")
  expect(input.maxLength).toBe(500)
  change("Explanation", "  ")
  click("Add note with arrow")
  expect(props.onNote).not.toHaveBeenCalled()
  change("Explanation", "  Start here  ")
  click("Add note with arrow")
  expect(props.onNote).toHaveBeenCalledExactlyOnceWith(first, "Start here")
  expect(input.value).toBe("")
  expect(props.onDraft).not.toHaveBeenCalled()
  click("New screen")
  expect(
    screen.getByRole<HTMLButtonElement>("button", { name: "Note" }).disabled,
  ).toBe(true)
})
