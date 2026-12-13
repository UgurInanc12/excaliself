import { expect, it } from "vitest"
import { inspectSelectors, previewDocument } from "./preview-document"

const base = {
  name: "Demo",
  width: 390,
  height: 600,
  css: "body{color: red}",
  actions: [],
}
it("copies inert controls but not executable, navigation or remote attributes", () => {
  const html = `<base href="https://example.org"><style>.ok{color:blue}</style><body class="demo"><form action="/save"><input type="password"><a href="/send" onclick="alert(1)">Test</a><script>alert(2)</script><iframe src="/outside"></iframe><img src="https://example.org/1"><button id="go">Go</button></form></body>`
  const d = new DOMParser().parseFromString(
    previewDocument({ ...base, html }),
    "text/html",
  )
  expect(d.body.className).toBe("demo")
  expect(d.querySelector("button")?.id).toBe("go")
  expect(
    d.querySelector(
      "script,base,iframe,[src],[href],[onclick],[action],input[type=password]",
    ),
  ).toBeNull()
  expect(
    d.querySelector("meta[http-equiv]")?.getAttribute("content"),
  ).toContain("default-src 'none'")
})
it("prevents breaking out of imported styles and preserves raster data only", () => {
  const d = new DOMParser().parseFromString(
    previewDocument({
      ...base,
      html: '<img src="data:image/png;base64,AAAA">',
      css: "</style><script>1</script>",
    }),
    "text/html",
  )
  expect(d.scripts.length).toBe(0)
  expect(d.images[0].src).toContain("data:image/png")
})
it("flags selectors that cannot match a visible control", () => {
  const action = {
    kind: "back" as const,
    id: "b",
    selector: "#none",
    label: "Back",
  }
  expect(
    inspectSelectors({ ...base, html: "<a>Test</a>", actions: [action] }),
  ).toEqual(["Back"])
})
