import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types"
import { useLayoutEffect, useState } from "react"
import { type Anchor, readAnchor, type View } from "./canvas-view"

export function anchors(api: ExcalidrawImperativeAPI) {
  const result: Anchor[] = []
  for (const el of api.getSceneElements()) {
    const ref = readAnchor(el)
    if (ref)
      result.push({
        id: el.id,
        x: el.x,
        y: el.y,
        width: el.width,
        height: el.height,
        angle: el.angle,
        opacity: el.opacity,
        locked: el.locked,
        ...ref,
      })
  }
  return result
}
export function viewport(api: ExcalidrawImperativeAPI): View {
  const { scrollX, scrollY, width, height, zoom } = api.getAppState()
  return { scrollX, scrollY, width, height, zoom: zoom.value }
}
function snapshot(api: ExcalidrawImperativeAPI) {
  const state = api.getAppState()
  return {
    ...viewport(api),
    items: anchors(api),
    selected: state.selectedElementIds,
    interactive:
      state.activeTool.type === "selection" &&
      !state.viewModeEnabled &&
      !state.resizingElement &&
      !state.isRotating &&
      !state.editingTextElement,
  }
}
export function useScreenView(api: ExcalidrawImperativeAPI) {
  const [view, setView] = useState(() => snapshot(api))
  useLayoutEffect(() => {
    let raf = 0
    let moving = false
    function update() {
      raf = 0
      const next = snapshot(api)
      if (moving) next.interactive = false
      setView(next)
    }
    function schedule() {
      if (!raf) raf = requestAnimationFrame(update)
    }
    const unsub = [
      api.onChange(schedule),
      api.onScrollChange(schedule),
      api.onPointerDown(() => {
        moving = true
        schedule()
      }),
      api.onPointerUp(() => {
        moving = false
        schedule()
      }),
    ]
    schedule()
    return () => {
      cancelAnimationFrame(raf)
      for (const off of unsub) off()
    }
  }, [api])
  return view
}
