import { render } from "@testing-library/react"
import { expect, it } from "vitest"
import { LiveScreen } from "./LiveScreen"

it("fits changed source dimensions without resizing a manual anchor", () => {
  const anchor = {
    id: "a",
    x: 0,
    y: 0,
    width: 900,
    height: 648,
    angle: 0,
    opacity: 100,
    screenId: "s",
    revision: 1,
    locked: false,
  }
  const page = (width: number, height: number) => (
    <LiveScreen
      anchor={anchor}
      frame={{
        id: "s",
        name: "Page",
        width,
        height,
        revision: 1,
        html: "<p>Text</p>",
        css: "",
        actions: [],
      }}
      left={0}
      top={0}
      width={900}
      height={648}
      active={false}
      selected={false}
      interactive
      editing={false}
      memory={new Map()}
      focus={() => {}}
      edit={() => {}}
      onAction={() => {}}
    />
  )
  const { container, rerender } = render(page(900, 600))
  for (const [w, h] of [
    [900, 1200],
    [390, 844],
    [1280, 800],
  ]) {
    rerender(page(w, h))
    const body = container.querySelector<HTMLElement>(".hf-body")
    expect(body?.style.width).toBe(`${w}px`)
    expect(body?.style.height).toBe(`${h}px`)
    const zoom = Number(body?.style.transform.match(/scale\(([^)]+)\)/)?.[1])
    expect(zoom * w).toBeLessThanOrEqual(900)
    expect(zoom * h).toBeLessThanOrEqual(648)
    expect(
      container.querySelector<HTMLElement>(".hf-screen")?.style.height,
    ).toBe("648px")
  }
})
