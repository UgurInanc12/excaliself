// @vitest-environment node
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server"
import { expect, test, vi } from "vitest"
import { demoAdmin } from "@/db/demo-content"
import { createPreviewDb } from "@/db/preview"
import { rooms } from "@/features/collab/room-registry"
import { loadRoomScene, saveRoomScene } from "@/features/collab/scene-store"
import { createMcpServer } from "@/features/mcp/tools"

vi.mock("@/db", () => ({ db: undefined }))
test("direct HTML tools require the configured grant and Team drawing and persist through its Room", async () => {
  const db = await createPreviewDb()
  const drawingId = "demo-system-overview",
    frameId = crypto.randomUUID()
  const grant = crypto.randomUUID()
  rooms.loadScene = (id) => loadRoomScene(db, id)
  rooms.saveScene = (id, els) => saveRoomScene(db, id, els)
  const content = {
    name: "Trial",
    html: "<b>Alpha</b>",
    css: "",
    actions: [],
    width: 390,
    height: 844,
  }
  const call = async (
    name: string,
    args: object,
    grantId: string | undefined = grant,
  ) => {
    const server = createMcpServer(
      db,
      { ...demoAdmin, client: "test", grantId },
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
      if (!result || result.isError)
        throw new Error(result?.content[0].text ?? "Denied")
      return JSON.parse(result.content[0].text)
    } finally {
      await server.close()
    }
  }
  const save = "write_html_frame",
    layout = "layout_html_frames",
    input = { frameId, base: 0, content }
  try {
    vi.stubEnv("MCP_HTML_GRANT_ID", "")
    vi.stubEnv("MCP_HTML_DRAWING_ID", drawingId)
    await expect(call(save, input)).rejects.toThrow()
    vi.stubEnv("MCP_HTML_GRANT_ID", grant)
    await expect(call(save, input, "other")).rejects.toThrow()
    await expect(
      call(save, { ...input, drawingId: "demo-welcome" }),
    ).rejects.toThrow()
    vi.stubEnv("MCP_HTML_DRAWING_ID", "demo-welcome")
    await expect(
      call(save, { ...input, drawingId: "demo-welcome" }),
    ).rejects.toThrow()
    vi.stubEnv("MCP_HTML_DRAWING_ID", drawingId)
    expect((await call("list_html_frames", {})).frames).toEqual([])
    expect(await call(save, input)).toMatchObject({ id: frameId, revision: 1 })
    await expect(call(save, input)).rejects.toThrow(/Stale/)
    const target = {
      placements: [
        { frameId, x: 1234, y: 240, width: 390, note: "Start here" },
      ],
      links: [],
    }
    await expect(call(layout, target, "other")).rejects.toThrow()
    await expect(
      call(layout, {
        ...target,
        placements: [...target.placements, ...target.placements],
      }),
    ).rejects.toThrow()
    expect(await call(layout, target)).toMatchObject({ placements: 1 })
    await call(layout, target)
    expect(
      (await call("list_html_frames", {})).frames[0].placements,
    ).toMatchObject([{ x: 1234, y: 240 }])
    expect(
      (
        await call(save, {
          ...input,
          base: 1,
          content: { ...content, name: "Edited" },
        })
      ).revision,
    ).toBe(2)
    expect((await call("read_html_frame", { frameId })).name).toBe("Edited")
    expect(
      (await loadRoomScene(db, drawingId)).elements.some(
        (e) => e.id === "system-browser",
      ),
    ).toBe(true)
  } finally {
    vi.unstubAllEnvs()
  }
}, 30000)
