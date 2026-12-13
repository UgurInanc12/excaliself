// @vitest-environment node
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server"
import { expect, test, vi } from "vitest"
import { demoAdmin } from "@/db/demo-content"
import { createPreviewDb } from "@/db/preview"
import { drawingEdits } from "@/features/drawing-edits/store"
import { createMcpServer } from "@/features/mcp/tools"
import { applyFrameProposal } from "./apply"

vi.mock("@/db", () => ({ db: undefined }))
test("HTML frame proposals require explicit acceptance and check member and revision", async () => {
  const db = await createPreviewDb()

  const drawingId = "demo-welcome",
    frameId = crypto.randomUUID()
  const content = {
    name: "Trial",
    html: "<b>Alpha</b>",
    css: "",
    actions: [],
    width: 390,
    height: 844,
  }
  const call = async (name: string, args: object) => {
    const server = createMcpServer(
      db,
      { ...demoAdmin, client: "test" },
      "http://localhost",
    )
    const tx = new WebStandardStreamableHTTPServerTransport({
      enableJsonResponse: true,
      sessionIdGenerator: undefined,
    })
    await server.connect(tx)
    try {
      const response = await tx.handleRequest(
        new Request("http://localhost/api/mcp", {
          method: "POST",
          headers: {
            accept: "application/json, text/event-stream",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name, arguments: { drawingId, ...args } },
          }),
        }),
      )
      const { result } = await response.json()
      expect(result.isError, result.content[0].text).not.toBe(true)
      return JSON.parse(result.content[0].text)
    } finally {
      await server.close()
    }
  }
  const propose = () =>
    call("propose_html_frame", {
      frameId: frameId.toUpperCase(),
      base: 0,
      content,
      note: "Start here",
    })
  const first = await propose()
  expect(first.status).toBe("pending")
  expect(drawingEdits.pending(demoAdmin.id, drawingId)?.screen?.frameId).toBe(
    frameId,
  )
  expect(drawingEdits.pending(demoAdmin.id, drawingId)?.screen?.note).toBe(
    "Start here",
  )
  expect((await call("list_html_frames", {})).frames).toEqual([])
  expect(drawingEdits.decide(first.editId, demoAdmin.id, "discarded")).toBe(
    true,
  )
  expect(await applyFrameProposal(db, demoAdmin.id, first.editId)).toBe(false)
  const next = await propose()
  expect(await applyFrameProposal(db, "other", next.editId)).toBe(false)
  expect(await applyFrameProposal(db, demoAdmin.id, next.editId)).toBe(true)
  expect(await applyFrameProposal(db, demoAdmin.id, next.editId)).toBe(false)
  expect(await call("read_html_frame", { frameId })).toMatchObject({
    ...content,
    revision: 1,
  })
  expect((await call("list_html_frames", {})).frames[0].placements).toEqual([])
  expect((await call("list_html_frames", {})).frames[0]).not.toHaveProperty(
    "html",
  )
  expect((await call("validate_html_flow", { start: frameId })).issues).toEqual(
    [],
  )
}, 30000)
