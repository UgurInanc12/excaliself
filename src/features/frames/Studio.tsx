import { useBlocker, useLoaderData } from "@tanstack/react-router"
import {
  ChevronDown,
  CodeXml,
  Copy,
  Monitor,
  PanelsTopLeft,
  Plus,
  Smartphone,
  Tablet,
  X,
} from "lucide-react"
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react"
import { z } from "zod"
import { m } from "@/paraglide/messages"
import {
  type Action,
  type Frame,
  type FrameContent,
  frameContentSchema,
  frameIdSchema,
} from "./model"
import { previewDocument } from "./preview-document"
import { frameHistory, importFrames, listFrames, saveFrame } from "./server"
import "./studio.css"

type Props = {
  drawingId: string
  initialId?: string
  onClose: () => void
  onPlace: (frame: Frame) => void
  onNote: (frame: Frame, text: string) => boolean
  onFocus?: (frame: Frame) => void
  onLoaded: (frames: Frame[]) => void
  onSaved: (frames: Frame[]) => void
  onDraft: (frame: Frame | null) => void
}
function blank(): Frame {
  return {
    id: crypto.randomUUID(),
    revision: 0,
    name: m.frame_untitled(),
    html: "",
    css: "",
    width: 390,
    height: 844,
    actions: [],
  }
}
function content({
  name,
  html,
  css,
  width,
  height,
  actions,
}: Frame): FrameContent {
  return { name, html, css, width, height, actions }
}
function Presets({
  frame,
  update,
}: {
  frame: Frame
  update: (changes: Partial<FrameContent>) => void
}) {
  const { width, height } = frame
  const devices = [
    [Smartphone, m.frame_phone(), 390, 844],
    [Tablet, m.frame_tablet(), 768, 1024],
    [Monitor, m.frame_desktop(), 1280, 800],
  ] as const
  return (
    <div className="fs-row fs-tools">
      {devices.map(([Icon, label, w, h]) => (
        <button
          type="button"
          key={w}
          title={`${label} · ${w} × ${h}`}
          aria-pressed={width === w && height === h}
          onClick={() => update({ width: w, height: h })}
        >
          <Icon />
          {label}
        </button>
      ))}
    </div>
  )
}
function Size({
  label,
  value,
  max,
  onChange,
}: {
  label: string
  value: number
  max: number
  onChange: (n: number) => void
}) {
  const [input, setInput] = useState<string>()
  return (
    <label>
      {label}
      <input
        type="number"
        min={240}
        max={max}
        value={input ?? value}
        onBlur={() => setInput(undefined)}
        onChange={(e) => {
          setInput(e.target.value)
          if (e.target.validity.valid && e.target.value)
            onChange(e.target.valueAsNumber)
        }}
      />
    </label>
  )
}
const bundle = z
  .array(z.looseObject({ id: frameIdSchema, revision: z.int().nonnegative() }))
  .min(1)
  .max(128)
function readLocal(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(file)
  })
}
function download(name: string, text: string, type: string) {
  const link = document.createElement("a")
  link.download = name
  link.href = URL.createObjectURL(new Blob([text], { type }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
function Connections({
  actions,
  frames,
  update,
}: {
  actions: Action[]
  frames: Frame[]
  update: (actions: Action[]) => void
}) {
  const kinds = {
    continue: m.frame_continue(),
    skip: m.frame_skip(),
    back: m.frame_back(),
    edit: m.frame_edit(),
    return: m.frame_return(),
    success: m.frame_success(),
    error: m.frame_error(),
  }
  return (
    <div className="fs-scroll">
      {actions.map((a) => {
        function change(patch: Partial<Action>) {
          update(
            actions.map((item) => (item === a ? { ...item, ...patch } : item)),
          )
        }
        return (
          <div className="fs-action" key={a.id}>
            <div className="fs-row">
              <label>
                {m.frame_label()}
                <input
                  maxLength={180}
                  value={a.label}
                  onChange={(e) => change({ label: e.target.value })}
                />
              </label>
              <label>
                {m.frame_kind()}
                <select
                  value={a.kind}
                  onChange={(e) =>
                    change({
                      kind: e.target.value as Action["kind"],
                      target: e.target.value === "back" ? undefined : a.target,
                    })
                  }
                >
                  {Object.entries(kinds).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              {m.frame_selector()}
              <input
                maxLength={320}
                placeholder='[data-action="next"]'
                value={a.selector}
                onChange={(e) => change({ selector: e.target.value })}
              />
            </label>
            {a.kind !== "back" && (
              <label>
                {m.frame_target()}
                <select
                  value={a.target ?? ""}
                  onChange={(e) =>
                    change({ target: e.target.value || undefined })
                  }
                >
                  <option value="">
                    {a.kind === "return"
                      ? m.frame_return()
                      : m.frame_missing_target()}
                  </option>
                  {frames.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              {m.frame_when()}
              <input
                placeholder="plan=gold"
                value={a.when ?? ""}
                onChange={(e) => change({ when: e.target.value || undefined })}
              />
            </label>
            <button
              type="button"
              onClick={() => update(actions.filter((item) => item !== a))}
            >
              {m.frame_remove()}
            </button>
          </div>
        )
      })}
      <button
        type="button"
        onClick={() =>
          update([
            ...actions,
            {
              id: crypto.randomUUID(),
              label: kinds.continue,
              selector: '[data-action="next"]',
              kind: "continue",
            },
          ])
        }
      >
        <Plus />
        {m.frame_add()}
      </button>
    </div>
  )
}
const maxDrafts = 8
const drafts = new Map<string, Frame>()

export function Studio(props: Props) {
  const { session } = useLoaderData({ from: "/_app" })
  const scope = JSON.stringify([session.user.id, props.drawingId])
  return <Editor key={scope} scope={scope} {...props} />
}

function Editor({
  scope,
  drawingId,
  initialId,
  onClose,
  onPlace,
  onNote,
  onFocus,
  onLoaded,
  onSaved,
  onDraft,
}: Props & { scope: string }) {
  const inspector = useRef<HTMLElement>(null)
  const [expanded, setExpanded] = useState(true)
  const [frames, setFrames] = useState<Frame[]>([])
  const [base, setBase] = useState(blank)
  const [draft, setDraft] = useState(base)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  const [request, setRequest] = useState({ id: initialId, preserve: false })
  const [ready, setReady] = useState(false)
  const [history, setHistory] = useState<Frame[]>([])
  const [panel, setPanel] = useState("HTML")
  const [note, setNote] = useState("")
  const dirty = draft !== base
  const unsaved = dirty || !!note.trim()
  const loaded = useEffectEvent(onLoaded)
  const publish = useEffectEvent((frame: Frame | null) => onDraft(frame))
  useEffect(() => {
    if (dirty) publish(draft)
  }, [dirty, draft])
  useEffect(() => {
    if (dirty) return () => publish(null)
  }, [dirty])
  useEffect(() => {
    if (!ready) return
    drafts.delete(scope)
    if (!dirty) return
    drafts.set(scope, draft)
    if (drafts.size > maxDrafts) {
      const oldest = drafts.keys().next().value
      if (oldest !== undefined) drafts.delete(oldest)
    }
  }, [scope, ready, dirty, draft])
  const select = useCallback((frame: Frame) => {
    setNote("")
    setBase(frame)
    setDraft(frame)
    setError("")
    setPanel("HTML")
  }, [])
  function discard() {
    return !unsaved || window.confirm(m.frame_confirm())
  }
  function leave() {
    if (busy || !discard()) return false
    if (dirty) drafts.delete(scope)
    return true
  }
  function close() {
    if (leave()) onClose()
  }
  function update(changes: Partial<FrameContent>) {
    setError("")
    setDraft({ ...draft, ...changes })
  }
  useEffect(() => {
    if (error)
      inspector.current?.querySelector<HTMLElement>('[role="alert"]')?.focus()
  }, [error])
  useEffect(() => {
    const previous = document.activeElement
    inspector.current?.focus()
    return () => {
      if (
        previous instanceof HTMLElement &&
        document.activeElement === document.body
      )
        previous.focus()
    }
  }, [])
  useBlocker({
    disabled: !unsaved && !busy,
    enableBeforeUnload: true,
    shouldBlockFn: () => !leave(),
  })
  useEffect(() => {
    let active = true
    setLoading(true)
    listFrames({ data: { drawingId } }).then(
      (items) => {
        if (!active) return
        setFrames(items)
        loaded(items)
        if (request.preserve) {
          setLoading(false)
          return
        }
        const recovered = drafts.get(scope)
        const id = recovered?.id ?? request.id
        const current = items.find((f) => f.id === id)
        select(current ?? (id ? blank() : (items[0] ?? blank())))
        if (recovered) {
          setDraft(recovered)
          if (recovered.revision && recovered.revision !== current?.revision)
            setError(m.frame_stale())
        } else if (id && !current) setError(m.frame_missing_target())
        setReady(true)
        setLoading(false)
      },
      () => {
        if (active) {
          setError(m.frame_failed())
          setLoading(false)
        }
      },
    )
    return () => {
      active = false
    }
  }, [drawingId, request, scope, select])
  const requested = useRef(initialId)
  const openScreen = useEffectEvent((id: string) => {
    setExpanded(true)
    if (draft.id === id || !leave()) return
    const frame = frames.find((item) => item.id === id)
    if (frame) select(frame)
    else setRequest({ id, preserve: false })
  })
  useEffect(() => {
    if (busy || loading || requested.current === initialId) return
    requested.current = initialId
    if (initialId) openScreen(initialId)
  }, [busy, loading, initialId])
  function duplicate() {
    if (note.trim() && !window.confirm(m.frame_confirm())) return
    const id = crypto.randomUUID()
    const actions = draft.actions.map((a) =>
      a.target === draft.id ? { ...a, target: id } : a,
    )
    select(blank())
    setDraft({
      ...draft,
      id,
      actions,
      name: m.frame_copy({ name: draft.name }).slice(0, 160),
      revision: 0,
    })
  }
  async function showHistory() {
    setBusy(true)
    try {
      setHistory(await frameHistory({ data: { drawingId, frameId: draft.id } }))
      setPanel("history")
      setError("")
    } catch {
      setError(m.frame_failed())
    } finally {
      setBusy(false)
    }
  }
  async function importFile(file: File) {
    if (!discard()) return
    let saved: Frame[]
    setBusy(true)
    try {
      if (/\.html?$/i.test(file.name) && file.size <= 1572864) {
        const frame = blank()
        const html = await readLocal(file)
        select(frame)
        setDraft({
          ...frame,
          name: file.name.replace(/\.html?$/i, "").slice(0, 160),
          html,
        })
        return
      }
      if (!/\.json$/i.test(file.name) || file.size > 34 * 1024 * 1024)
        throw new Error()
      const incoming = bundle
        .parse(JSON.parse(await readLocal(file)))
        .map(({ id, revision, ...fields }) => ({
          id,
          revision,
          ...frameContentSchema.parse(fields),
        }))
      const ids = new Set(incoming.map((f) => f.id))
      if (ids.size !== incoming.length) throw new Error()
      saved = await importFrames({
        data: { drawingId, frames: incoming },
      })
      setFrames([...saved, ...frames.filter((f) => !ids.has(f.id))])
      select(saved[0])
    } catch {
      setError(m.frame_import_error())
      return
    } finally {
      setBusy(false)
    }
    onSaved(saved)
  }
  async function save() {
    if (busy || loading || !ready) return
    for (const action of draft.actions) {
      if (
        action.kind !== "back" &&
        action.kind !== "return" &&
        !action.target
      ) {
        setPanel("connect")
        setError(m.frame_missing_target())
        return
      }
      try {
        document.createDocumentFragment().querySelector(action.selector)
      } catch {
        setPanel("connect")
        setError(m.frame_invalid_selector())
        return
      }
    }
    const parsed = frameContentSchema.safeParse(content(draft))
    if (!parsed.success) {
      if (parsed.error.issues.some((issue) => issue.path.includes("when"))) {
        setPanel("connect")
        setError(m.frame_invalid_condition())
      } else setError(m.frame_save_error())
      return
    }
    let saved: Frame
    setBusy(true)
    try {
      saved = await saveFrame({
        data: {
          drawingId,
          frameId: draft.id,
          base: draft.revision,
          content: parsed.data,
        },
      })
      setFrames([saved, ...frames.filter((f) => f.id !== saved.id)])
      setBase(saved)
      setDraft(saved)
      setError("")
    } catch (error) {
      setError(
        error instanceof Error && /stale|conflict/i.test(error.message)
          ? m.frame_stale()
          : m.frame_save_error(),
      )
      return
    } finally {
      setBusy(false)
    }
    onSaved([saved])
  }
  return (
    <aside
      ref={inspector}
      tabIndex={-1}
      className="frame-studio"
      aria-label={m.frame_open_studio()}
      onKeyUp={(e) => e.stopPropagation()}
      onPaste={(e) => e.stopPropagation()}
      onCopy={(e) => e.stopPropagation()}
      onCut={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === "Escape") close()
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
          e.preventDefault()
          if (dirty || !draft.revision) void save()
        }
      }}
    >
      <header className="fs-row">
        <h2>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <CodeXml />
            {m.frame_open_studio()}
            <ChevronDown />
          </button>
        </h2>
        <span role="status">
          {loading
            ? m.frame_loading()
            : busy
              ? m.frame_busy()
              : unsaved
                ? m.frame_dirty()
                : draft.revision
                  ? m.frame_revision({ number: draft.revision })
                  : null}
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={close}
          aria-label={m.frame_close()}
        >
          <X />
        </button>
      </header>
      {error && (
        <div className="fs-row fs-error" role="alert" tabIndex={-1}>
          {error}
          <button
            type="button"
            disabled={busy || loading}
            onClick={() =>
              setRequest({
                id: draft.revision ? draft.id : initialId,
                preserve: unsaved,
              })
            }
          >
            {m.frame_reload()}
          </button>
        </div>
      )}
      {ready && !loading && expanded && (
        <fieldset disabled={busy} className="fs-layout">
          <section className="fs-edit">
            <div className="fs-row">
              <select
                aria-label={m.frame_screens()}
                value={draft.id}
                onChange={(e) => {
                  const frame = frames.find((f) => f.id === e.target.value)
                  if (frame && discard()) {
                    select(frame)
                    onFocus?.(frame)
                  }
                }}
              >
                {!draft.revision && (
                  <option value={draft.id}>{draft.name}</option>
                )}
                {frames.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  if (discard()) select(blank())
                }}
              >
                <Plus />
                {m.frame_new()}
              </button>
              <button
                type="button"
                title={m.drawings_action_duplicate()}
                aria-label={m.drawings_action_duplicate()}
                onClick={duplicate}
              >
                <Copy />
              </button>
            </div>
            <div className="fs-fields">
              <label>
                {m.frame_name()}
                <input
                  maxLength={160}
                  value={draft.name}
                  onChange={(e) => update({ name: e.target.value })}
                />
              </label>
              <Size
                label={m.frame_width()}
                value={draft.width}
                max={4096}
                onChange={(width) => update({ width })}
              />
              <Size
                label={m.frame_height()}
                value={draft.height}
                max={16000}
                onChange={(height) => update({ height })}
              />
            </div>
            <Presets frame={draft} update={update} />
            <div className="fs-row fs-tabs">
              {Object.entries({
                HTML: "HTML",
                CSS: "CSS",
                connect: m.frame_connect(),
                note: m.frame_note(),
                files: m.frame_files(),
              }).map(([name, label]) => (
                <button
                  type="button"
                  key={name}
                  disabled={name === "note" && !draft.revision}
                  aria-pressed={panel === name}
                  onClick={() => setPanel(name)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                disabled={!draft.revision}
                aria-pressed={panel === "history"}
                onClick={showHistory}
              >
                {m.frame_history()}
              </button>
            </div>
            {panel === "connect" ? (
              <Connections
                actions={draft.actions}
                frames={frames}
                update={(actions) => update({ actions })}
              />
            ) : panel === "note" ? (
              <div className="fs-scroll">
                <label>
                  {m.frame_explanation()}
                  <textarea
                    maxLength={500}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className={dirty ? undefined : "fs-primary"}
                  disabled={dirty || !note.trim() || note.length > 500}
                  onClick={() => {
                    if (onNote(base, note.trim())) setNote("")
                  }}
                >
                  {m.frame_add_note()}
                </button>
              </div>
            ) : panel === "files" ? (
              <div className="fs-scroll">
                <p>{m.frame_import_hint()}</p>
                <label>
                  {m.frame_import()}
                  <input
                    type="file"
                    accept=".html,.htm,.json"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ""
                      if (file) void importFile(file)
                    }}
                  />
                </label>
                <button
                  type="button"
                  disabled={!frames.length || dirty}
                  onClick={() =>
                    download(
                      "frames.json",
                      JSON.stringify(frames),
                      "application/json",
                    )
                  }
                >
                  {m.frame_export()}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    download(
                      `${draft.name}.html`,
                      previewDocument(draft),
                      "text/html",
                    )
                  }
                >
                  {m.frame_download()}
                </button>
              </div>
            ) : panel === "history" ? (
              <div className="fs-scroll">
                {history.map((item) => (
                  <div className="fs-row" key={item.revision}>
                    <strong>
                      {m.frame_revision({ number: item.revision })}
                    </strong>
                    <bdi>{item.name}</bdi>
                    {item.revision !== draft.revision && (
                      <button
                        type="button"
                        onClick={() => {
                          if (discard()) {
                            update(content(item))
                            setPanel("HTML")
                          }
                        }}
                      >
                        {m.frame_restore()}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <textarea
                key={panel}
                aria-label={panel}
                spellCheck={false}
                value={panel === "HTML" ? draft.html : draft.css}
                onChange={(e) =>
                  update(
                    panel === "HTML"
                      ? { html: e.target.value }
                      : { css: e.target.value },
                  )
                }
              />
            )}
            {(panel === "HTML" || panel === "CSS") && (
              <p>{m.frame_source_warning()}</p>
            )}
          </section>
          <div className="fs-row fs-save">
            {!unsaved && !!draft.revision && (
              <button type="button" onClick={() => onPlace(draft)}>
                <PanelsTopLeft />
                {m.frame_place()}
              </button>
            )}
            {unsaved && (
              <button
                type="button"
                onClick={() => {
                  if (discard()) select(base)
                }}
              >
                {m.frame_discard()}
              </button>
            )}
            <button
              type="button"
              className={panel === "note" && !dirty ? undefined : "fs-primary"}
              disabled={!dirty && !!draft.revision}
              onClick={save}
            >
              {m.frame_save()}
            </button>
          </div>
        </fieldset>
      )}
    </aside>
  )
}
