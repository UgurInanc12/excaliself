// @vitest-environment node
// (wawoff2 rejects jsdom's typed arrays.)
import { createRequire } from "node:module"
import { expect, test } from "vitest"
import { exportImage } from "./image"

const label = {
  id: "label",
  type: "text",
  x: 0,
  y: 0,
  width: 120,
  height: 25,
  text: "Hello 漢字",
  fontSize: 20,
  fontFamily: 5,
}
const options = {
  darkMode: false,
  background: true,
  backgroundColor: "#ffffff",
  padding: 10,
  scale: 2,
}

test("renders a PNG at the scaled size", async () => {
  const image = await exportImage([label], new Map(), {
    ...options,
    format: "png",
  })
  const png = image?.data ?? Buffer.alloc(0)
  expect(png.subarray(1, 4).toString()).toBe("PNG")
  // IHDR holds the pixel size: (120 + 2 × 10) × 2 by (25 + 2 × 10) × 2.
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([280, 90])
  expect(image).toMatchObject({ width: 280, height: 90 })
})

test("draws CJK text after an arrow or an emoji", async () => {
  const render = async (text: string) =>
    (
      await exportImage([{ ...label, text }], new Map(), {
        ...options,
        format: "png",
      })
    )?.data
  // Were the last CJK character left blank, both images would be the same.
  for (const text of ["→ 漢字", "👩‍💻 漢字", "漢😀字"])
    expect(await render(text)).not.toEqual(await render(text.slice(0, -1)))
})

test("refuses a PNG over 4096 × 4096 pixels", async () => {
  await expect(
    exportImage([{ ...label, width: 3000, height: 3000 }], new Map(), {
      ...options,
      format: "png",
    }),
  ).rejects.toThrow("Use a smaller scale, or SVG")
})

test("draws an image at its own size in a wider PNG", async () => {
  // A 400 × 300 image, red on the left half and blue on the right.
  const halves = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="200" height="300" fill="#f00"/><rect x="200" width="200" height="300" fill="#00f"/></svg>`
  const files = new Map([
    [
      "file",
      {
        mimeType: "image/svg+xml",
        dataURL: `data:image/svg+xml;base64,${Buffer.from(halves).toString("base64")}`,
      },
    ],
  ])
  const scene = [
    { id: "image", type: "image", x: 0, y: 0, width: 400, height: 300 },
    { id: "far", type: "rectangle", x: 1150, y: 0, width: 50, height: 50 },
  ].map((element) => ({ ...element, fileId: "file", scale: [1, 1] }))
  const image = await exportImage(scene, files, {
    ...options,
    padding: 0,
    scale: 1,
    format: "png",
  })
  expect(image).toMatchObject({ width: 1200, height: 300 })

  // exportImage has loaded resvg's wasm: read the PNG's pixels back with it.
  const { Resvg } = createRequire(import.meta.url)("@resvg/resvg-wasm")
  const png = `data:image/png;base64,${image?.data.toString("base64")}`
  const pixels = new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="300"><image href="${png}" width="1200" height="300"/></svg>`,
  ).render().pixels as Uint8Array
  const rgb = (x: number, y: number) =>
    [...pixels.subarray((y * 1200 + x) * 4, (y * 1200 + x) * 4 + 3)].join()
  expect([rgb(100, 150), rgb(300, 150)]).toEqual(["255,0,0", "0,0,255"])
})
