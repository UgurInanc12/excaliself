import { CodeXml, Scan } from "lucide-react"
import { type CSSProperties, memo, useEffect, useMemo, useRef } from "react"
import { m } from "@/paraglide/messages"
import type { Anchor } from "./canvas-view"
import { HEADER } from "./cards"
import type { Frame } from "./model"
import { previewDocument } from "./preview-document"

export type InputState = { values: Record<string, string>; choices: boolean[] }
export type ScreenEvent =
  | ({ type: "frame:click"; ids: string[] } & InputState)
  | { type: "frame:close" }
  | { type: "frame:zoom"; x: number; y: number; dy: number }

type Props = {
  anchor: Anchor
  frame: Frame
  left: number
  top: number
  width: number
  height: number
  active: boolean
  selected: boolean
  interactive: boolean
  editing: boolean
  memory: Map<string, InputState>
  onAction: (a: Anchor, frame: Frame, event: ScreenEvent) => void
  focus: (item: Anchor) => void
  edit: (id: string) => void
}

// Only the clipped viewport changes on pan. The page and its native form
// controls stay mounted until the card leaves the viewport or source changes.
const Body = memo(function Body({
  frame,
  anchorId,
  memory,
  dispatch,
}: {
  frame: Frame
  anchorId: string
  memory: Map<string, InputState>
  dispatch: (event: ScreenEvent) => void
}) {
  const ref = useRef<HTMLIFrameElement>(null)
  const doc = useMemo(
    () => ({ key: crypto.randomUUID(), source: previewDocument(frame, true) }),
    [frame],
  )
  const callback = useRef(dispatch)
  useEffect(() => {
    callback.current = dispatch
  }, [dispatch])
  useEffect(() => {
    function receive(e: MessageEvent) {
      if (
        !ref.current ||
        e.origin !== "null" ||
        e.source !== ref.current.contentWindow
      )
        return
      const event = e.data
      if (
        event?.type === "frame:zoom" &&
        [event.x, event.y, event.dy].every(Number.isFinite)
      )
        callback.current(event)
      if (event?.type === "frame:close") callback.current(event)
      if (event?.type !== "frame:click" && event?.type !== "frame:state") return
      if (
        !event.values ||
        typeof event.values !== "object" ||
        !Array.isArray(event.choices)
      )
        return
      memory.set(anchorId, { values: event.values, choices: event.choices })
      if (event.type === "frame:click" && Array.isArray(event.ids))
        callback.current(event)
    }
    window.addEventListener("message", receive)
    return () => window.removeEventListener("message", receive)
  }, [memory, anchorId])
  return (
    <iframe
      ref={ref}
      key={doc.key}
      title={frame.name}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={doc.source}
      onLoad={() =>
        ref.current?.contentWindow?.postMessage(
          {
            type: "frame:init",
            rules: frame.actions.map(({ id, selector }) => ({ id, selector })),
            values: {},
            ...memory.get(anchorId),
          },
          "*",
        )
      }
    />
  )
})

export function LiveScreen({
  anchor,
  frame,
  left,
  top,
  width,
  height,
  active,
  interactive,
  selected,
  editing,
  focus,
  edit,
  memory,
  onAction,
}: Props) {
  const header = Math.min(height * 0.25, (HEADER * width) / frame.width)
  const scale = Math.min(width / frame.width, (height - header) / frame.height)
  const offset = (width - frame.width * scale) / 2
  const style: CSSProperties = {
    width,
    height,
    transform: `translate3d(${left}px, ${top}px,0) rotate(${anchor.angle}rad)`,
    opacity: anchor.opacity / 100,
  }
  const mini = width < 190 || header < 23
  return (
    <div
      data-html-screen={frame.id}
      data-anchor={anchor.id}
      data-active={active}
      data-selected={selected}
      data-interactive={interactive}
      className="hf-screen"
      style={style}
    >
      <div
        className="hf-title"
        style={{ height: header, fontSize: Math.min(16, header * 0.56) }}
      >
        <span>{frame.name}</span>
        {!mini && (
          <>
            <small>
              {frame.width} × {frame.height}
            </small>
            <button
              type="button"
              title={m.frame_focus()}
              aria-label={m.frame_focus()}
              onClick={() => focus(anchor)}
            >
              <Scan size={16} />
            </button>
            <button
              type="button"
              title={m.frame_edit_source()}
              aria-label={m.frame_edit_source()}
              aria-pressed={editing}
              onClick={() => edit(frame.id)}
            >
              <CodeXml size={16} />
            </button>
          </>
        )}
      </div>
      <div
        className="hf-body"
        style={{
          width: frame.width,
          height: frame.height,
          marginLeft: offset,
          transform: `scale(${scale})`,
        }}
        inert={!interactive}
      >
        <Body
          anchorId={anchor.id}
          frame={frame}
          memory={memory}
          dispatch={(e) => onAction(anchor, frame, e)}
        />
      </div>
    </div>
  )
}
