import { z } from "zod"

export const frameIdSchema = z.uuid().toLowerCase()

const actionSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    label: z.string().trim().min(1).max(180),
    selector: z.string().trim().min(1).max(320),
    kind: z.enum([
      "continue",
      "skip",
      "back",
      "edit",
      "return",
      "success",
      "error",
    ]),
    target: frameIdSchema.optional(),
    when: z
      .string()
      .regex(/^[\w.-]{1,80}=[^=\r\n]{1,120}$/)
      .optional(),
  })
  .strict()
  .refine((a) => a.kind === "back" || a.kind === "return" || !!a.target)
export const frameContentSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    html: z.string().max(1500000),
    css: z.string().max(1500000),
    width: z.number().int().min(240).max(4096),
    height: z.number().int().min(240).max(16000),
    actions: z
      .array(actionSchema)
      .max(200)
      .refine((a) => new Set(a.map((x) => x.id)).size === a.length),
  })
  .strict()
  .refine((v) => new TextEncoder().encode(JSON.stringify(v)).length <= 1572864)
export type FrameContent = z.infer<typeof frameContentSchema>
export type Frame = FrameContent & { id: string; revision: number }
export type Action = z.infer<typeof actionSchema>
export type Cursor = { current: string; history: string[]; returnTo?: string }
export function advance(
  state: Cursor,
  candidates: Action[],
  values: Record<string, string>,
): Cursor | undefined {
  const matching = candidates.filter((a) => {
    if (!a.when) return false
    const [k, v] = a.when.split("=")
    return Object.hasOwn(values, k) && values[k] === v
  })
  const actions = matching.length ? matching : candidates.filter((a) => !a.when)
  if (actions.length !== 1) return
  const a = actions[0]
  if (a.kind === "back") {
    const current = state.history.at(-1)
    return current
      ? { current, history: state.history.slice(0, -1) }
      : undefined
  }
  const returning =
    a.kind === "return" ||
    (state.returnTo && ["continue", "success"].includes(a.kind))
  const current = returning ? (state.returnTo ?? a.target) : a.target
  if (!current) return
  return {
    current,
    history: [...state.history.slice(-99), state.current],
    returnTo:
      a.kind === "edit"
        ? state.current
        : returning
          ? undefined
          : state.returnTo,
  }
}
export type Finding = {
  id: string
  reason:
    | "missing"
    | "unreachable"
    | "cycle"
    | "ambiguous"
    | "selector"
    | "fallback"
  label?: string
}
export function checkFlow(frames: Frame[], start: string) {
  const issues: Finding[] = []
  const index = new Map(frames.map((f) => [f.id, f]))
  const exits = new Set<string>()
  const edges = new Map<string, string[]>()
  for (const frame of frames) {
    const { id, actions } = frame
    const groups = new Map<string, Set<string>>()
    const targets: string[] = []
    if (!actions.length) exits.add(id)
    for (const a of actions) {
      if (a.kind === "back" || a.kind === "return") exits.add(id)
      else if (!a.target || !index.has(a.target))
        issues.push({ id, reason: "missing", label: a.label })
      else targets.push(a.target)
      const cases = groups.get(a.selector) ?? new Set<string>()
      if (cases.has(a.when ?? ""))
        issues.push({ id, reason: "ambiguous", label: a.label })
      cases.add(a.when ?? "")
      groups.set(a.selector, cases)
    }
    for (const [selector, cases] of groups)
      if (!cases.has(""))
        issues.push({ id, reason: "fallback", label: selector })
    edges.set(id, targets)
  }
  const seen = new Set([start])
  for (const id of seen) for (const next of edges.get(id) ?? []) seen.add(next)
  for (let size = -1; size !== exits.size; ) {
    size = exits.size
    for (const [id, targets] of edges)
      if (targets.some((t) => exits.has(t))) exits.add(id)
  }
  for (const [id, targets] of edges) {
    if (!seen.has(id)) issues.push({ id, reason: "unreachable" })
    if (!exits.has(id) && targets.length) issues.push({ id, reason: "cycle" })
  }
  return issues
}
