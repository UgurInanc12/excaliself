import { useMemo } from "react"
import type { FrameContent } from "./model"
import { previewDocument } from "./preview-document"

export function Preview({ frame }: { frame: FrameContent }) {
  // Changing an existing srcDoc adds a browser history entry for each edit.
  const preview = useMemo(
    () => ({ key: crypto.randomUUID(), doc: previewDocument(frame) }),
    [frame],
  )
  return (
    <iframe
      key={preview.key}
      title={frame.name}
      sandbox=""
      referrerPolicy="no-referrer"
      srcDoc={preview.doc}
      style={{ width: "100%", height: "100%", border: 0, background: "white" }}
    />
  )
}
