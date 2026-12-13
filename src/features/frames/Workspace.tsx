import type {
  AppState,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useLoaderData } from "@tanstack/react-router"
import {
  ArrowLeft,
  Hand,
  MousePointer2,
  Network,
  RotateCcw,
  Workflow,
  X,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { m } from "@/paraglide/messages"
import { type Anchor, focusView, project, routed } from "./canvas-view"
import { HEADER } from "./cards"
import { type InputState, LiveScreen, type ScreenEvent } from "./LiveScreen"
import { type Cursor, checkFlow, type Frame } from "./model"
import { attachNote, placeScreens } from "./placement"
import { inspectSelectors } from "./preview-document"
import { Studio } from "./Studio"
import { listFrames } from "./server"
import { anchors, useScreenView, viewport } from "./use-screen-view"
import "./player.css"

type API = ExcalidrawImperativeAPI
type Props = {
  api: API
  drawingId: string
  open: boolean
  setOpen: (open: boolean) => void
  online: boolean
}
function changeView(
  api: API,
  v: { zoom: number; scrollX: number; scrollY: number },
) {
  api.updateScene({
    appState: {
      scrollX: v.scrollX,
      scrollY: v.scrollY,
      zoom: { value: v.zoom as AppState["zoom"]["value"] },
      selectedElementIds: {},
    },
  })
}
function ordered(frames: Frame[]) {
  return [...frames].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true }),
  )
}
const empty: Frame[] = []
const messages = {
  missing: m.frame_missing_target,
  ambiguous: m.frame_ambiguous,
  unreachable: m.frame_unreachable,
  cycle: m.frame_no_exit,
  selector: m.frame_invalid_selector,
  fallback: m.frame_no_match,
}

export function Workspace({ api, drawingId, open, setOpen, online }: Props) {
  const { session } = useLoaderData({ from: "/_app" })
  const client = useQueryClient()
  const key = ["html-screens", session.user.id, drawingId] as const
  const query = useQuery({
    queryKey: key,
    queryFn: () => listFrames({ data: { drawingId } }),
    enabled: online,
    gcTime: 0,
    retry: 1,
    staleTime: 15000,
  })
  const frames = query.isError ? empty : (query.data ?? empty)
  const view = useScreenView(api)
  const [draft, setDraft] = useState<Frame | null>(null)
  const [editId, setEditId] = useState<string>()
  const [cursor, setCursor] = useState<Cursor>({ current: "", history: [] })
  const [inspect, setInspect] = useState(false)
  const [interact, setInteract] = useState(true)
  const [reset, setReset] = useState(0)
  const [memory] = useState(() => new Map<string, InputState>())
  const form = useRef<Record<string, string>>({})
  const byId = useMemo(() => new Map(frames.map((f) => [f.id, f])), [frames])
  const selected = view.items.find((item) => view.selected[item.id])
  const panelWidth = open && view.width > 760 ? 418 : 0
  const current =
    byId.get(cursor.current) ?? byId.get(selected?.screenId ?? "") ?? frames[0]
  const missing = view.items.some(
    (a) => (byId.get(a.screenId)?.revision ?? 0) < a.revision,
  )
  const { refetch } = query
  useEffect(() => {
    if (missing && online) void refetch()
  }, [missing, online, refetch])
  useEffect(() => {
    if (!open) {
      setDraft(null)
      setEditId(undefined)
    }
  }, [open])
  const findings = useMemo(() => {
    if (!inspect || !current) return []
    const issues = checkFlow(frames, current.id)
    for (const frame of frames)
      for (const label of inspectSelectors(frame))
        issues.push({ id: frame.id, reason: "selector", label })
    return issues
  }, [current, frames, inspect])
  function focus(item: Anchor, withPanel = open) {
    const v = viewport(api)
    changeView(
      api,
      focusView(
        item,
        v,
        withPanel && v.width > 760 ? 418 : 0,
        byId.get(item.screenId)?.width,
      ),
    )
  }
  function jump(id: string, withPanel = open) {
    const target = anchors(api).find((a) => a.screenId === id)
    if (!target) {
      toast.error(m.frame_missing_target())
      return false
    }
    focus(target, withPanel)
    return true
  }
  function edit(id: string) {
    setEditId(id)
    setOpen(true)
    jump(id, true)
  }
  function place(rows: Frame[], fit = false, note?: string): boolean {
    if (!rows.length) return false
    let inserted = false
    try {
      const placed = new Set(anchors(api).map((a) => a.screenId))
      const supplied = new Set(rows.map((f) => f.id))
      const group = [
        ...rows,
        ...frames.filter((f) => placed.has(f.id) && !supplied.has(f.id)),
      ]
      placeScreens(api, group, { fit, connections: true })
      if (note !== undefined) {
        const existing = new Set(api.getSceneElements().map((e) => e.id))
        inserted = attachNote(api, rows[0].id, note)
        if (!inserted) {
          toast.error(m.frame_placement_error())
          return false
        }
        const label = api
          .getSceneElements()
          .find((e) => e.type === "rectangle" && !existing.has(e.id))
        const target = anchors(api).find((a) => a.screenId === rows[0].id)
        if (target && label) {
          const box = {
            ...target,
            x: label.x,
            width: target.x + target.width - label.x,
            height: Math.max(label.height, target.height),
          }
          changeView(api, focusView(box, viewport(api), panelWidth, box.width))
        }
      } else if (!fit) jump(rows[0].id)
      return true
    } catch {
      if (!inserted) toast.error(m.frame_placement_error())
      return inserted
    }
  }
  function saved(rows: Frame[]) {
    client.setQueryData<Frame[]>(key, (old) =>
      Array.from(
        new Map([...(old ?? []), ...rows].map((f) => [f.id, f])).values(),
      ),
    )
    setDraft(null)
    place(rows, rows.length > 1)
  }
  function navigate(item: Anchor, frame: Frame, event: ScreenEvent) {
    if (event.type === "frame:close") {
      setInteract(false)
      return
    }
    if (event.type === "frame:zoom") {
      const v = viewport(api),
        ratio = item.width / frame.width
      const zoom = Math.max(
        0.1,
        Math.min(10, v.zoom * Math.exp(-event.dy * 0.002)),
      )
      const k = v.zoom / zoom - 1
      changeView(api, {
        zoom,
        scrollX: v.scrollX + (item.x + v.scrollX + event.x * ratio) * k,
        scrollY:
          v.scrollY + (item.y + v.scrollY + (HEADER + event.y) * ratio) * k,
      })
      return
    }
    form.current = { ...form.current, ...event.values }
    const actions = frame.actions.filter((a) => event.ids.includes(a.id))
    const next = routed(cursor, frame.id, actions, form.current)
    if (!next) {
      toast.error(actions.length > 1 ? m.frame_ambiguous() : m.frame_no_match())
      return
    }
    if (jump(next.current)) setCursor(next)
  }
  const ghost =
    draft && !view.items.some((a) => a.screenId === draft.id) ? draft : null
  const inset = Math.min(panelWidth, view.width / 2)
  const scale = ghost
    ? Math.max(
        0.05,
        Math.min(
          1,
          (view.width - inset - 80) / ghost.width,
          (view.height - 185) / (ghost.height + HEADER),
        ),
      )
    : 1
  const virtual = ghost
    ? {
        id: "draft",
        screenId: ghost.id,
        revision: 0,
        x:
          (view.width - inset - ghost.width * scale) / 2 / view.zoom -
          view.scrollX,
        y: 100 / view.zoom - view.scrollY,
        width: (ghost.width * scale) / view.zoom,
        height: ((ghost.height + HEADER) * scale) / view.zoom,
        angle: 0,
        locked: true,
        opacity: 100,
      }
    : null
  const items = virtual ? [...view.items, virtual] : view.items
  const enabled = view.interactive && interact
  return (
    <>
      <div className="hf-layer" data-html-canvas="">
        {items.map((item) => {
          const rect = project(item, view)
          const frame =
            draft?.id === item.screenId ? draft : byId.get(item.screenId)
          if (!rect || !frame || !item.opacity) return null
          return (
            <LiveScreen
              key={`${item.id}:${reset}`}
              anchor={item}
              frame={frame}
              {...rect}
              selected={!!view.selected[item.id]}
              active={cursor.current === frame.id}
              interactive={enabled}
              editing={open && editId === frame.id}
              memory={memory}
              onAction={navigate}
              focus={(a) => focus(a)}
              edit={edit}
            />
          )
        })}
      </div>
      {query.isError && (
        <button
          type="button"
          className="hf-retry"
          onClick={() => void refetch()}
        >
          {m.frame_failed()} {m.frame_reload()}
        </button>
      )}
      {frames.length > 0 && (
        <div className="hf-rail" data-editing={open}>
          <button
            type="button"
            title={m.frame_back()}
            aria-label={m.frame_back()}
            disabled={!cursor.history.length}
            onClick={() => {
              const prev = cursor.history.at(-1)
              if (prev && jump(prev))
                setCursor({
                  current: prev,
                  history: cursor.history.slice(0, -1),
                })
            }}
          >
            <ArrowLeft />
          </button>
          <select
            value={cursor.current}
            aria-label={m.frame_focus()}
            onChange={(e) => {
              const id = e.target.value
              if (id && jump(id)) setCursor({ current: id, history: [] })
            }}
          >
            <option value="">
              {m.frame_screens()} ({frames.length})
            </option>
            {ordered(frames).map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-pressed={interact}
            title={interact ? m.frame_move() : m.frame_interact()}
            aria-label={interact ? m.frame_move() : m.frame_interact()}
            onClick={() => setInteract(!interact)}
          >
            {interact ? <MousePointer2 /> : <Hand />}
          </button>
          <button
            type="button"
            title={m.frame_restart()}
            aria-label={m.frame_restart()}
            onClick={() => {
              form.current = {}
              memory.clear()
              setReset((n) => n + 1)
              setCursor({ current: "", history: [] })
            }}
          >
            <RotateCcw />
          </button>
          <button
            type="button"
            title={m.frame_arrange()}
            aria-label={m.frame_arrange()}
            disabled={!online}
            onClick={() => place(ordered(frames), true)}
          >
            <Network />
          </button>
          <button
            type="button"
            title={m.frame_flow()}
            aria-label={m.frame_flow()}
            aria-expanded={inspect}
            onClick={() => setInspect(!inspect)}
          >
            <Workflow />
          </button>
        </div>
      )}
      {inspect && current && (
        <aside className="hf-findings">
          <button
            type="button"
            aria-label={m.frame_close()}
            onClick={() => setInspect(false)}
          >
            <X />
          </button>
          <strong>{current.name}</strong>
          <p>{m.frame_flow_snapshot()}</p>
          {current.actions.map((a) => (
            <p key={a.id}>
              {a.label} → {byId.get(a.target ?? "")?.name ?? a.kind} {a.when}
            </p>
          ))}
          <hr />
          {findings.map((issue, i) => (
            <p key={`${issue.id}:${issue.reason}:${issue.label}:${i}`}>
              <b>{byId.get(issue.id)?.name}</b> {issue.label} ·{" "}
              {messages[issue.reason]()}
            </p>
          ))}
        </aside>
      )}
      {open && (
        <Studio
          drawingId={drawingId}
          initialId={editId ?? selected?.screenId}
          onClose={() => setOpen(false)}
          onPlace={(f) => place([f])}
          onLoaded={(items) => client.setQueryData(key, items)}
          onSaved={saved}
          onNote={(f, text) => place([f], false, text)}
          onDraft={setDraft}
          onFocus={(f) => jump(f.id)}
        />
      )}
    </>
  )
}
