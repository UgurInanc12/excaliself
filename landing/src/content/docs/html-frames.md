---
title: "HTML frames: design and play a screen flow"
description: "Create screen mockups with HTML and CSS, connect controls, review a prototype and place a diagram on a drawing."
---

Open a drawing where you have edit access. HTML pages appear directly on the canvas. Drag a page by its title strip, or click in the body to use a control. The header code button opens a source inspector alongside the board, not a second player. Pages outside the viewport unmount, while the board keeps their anchors. A screen is stored with its drawing; each canvas placement references that screen.

## Build a flow

1. Choose **HTML screens** from the canvas menu or code button. Enter a name, HTML and CSS. Save to place the page. Phone, Tablet and Desktop choose the source viewport. Select a screen in the bottom bar to focus it, or zoom with Ctrl and the wheel. Change to **Select or drag** to move pages by their bodies. Switch back to **Interact** for buttons and form controls.
2. In **Note**, add an explanation to a saved screen. This creates a normal editable text box and a bound arrow. You can also draw with the usual canvas tools. When drawing an arrow, screen contents yield pointer input to the native canvas.
3. Save a destination, then add a control such as `<button id="skip">Skip</button>` to the first screen. In **Connect**, add an action with selector `#skip`, choose Skip, select a destination and save. Click the button on the canvas. The viewport will focus the destination. Back uses the path you took. An Edit action can return to the originating screen on Continue.
4. For conditional routes use `name=value`, for example `plan=plus` for a select named `plan`. Add a fallback without a condition. Only use synthetic values. Restart clears the current run. **Flow** lists destinations and flags graph or selector problems. Reachability is relative to the starting screen. Structural checks cannot prove a condition is correct.
5. **Add missing screens and connections** restores missing placements, adds eligible connectors and fits the pages. Existing placements retain manual geometry. For clarity the automatic diagram omits back, return, self and high-fan-in navigation. Arrows are editable annotations, not routing rules: changing a canvas arrow alone does not rewrite a button. Edit destinations under **Connect**. Removing a card from the canvas does not delete the source. When copying between drawings import the source bundle separately.

## Sharing and files

Editors with member access to a drawing can read its screen sources. Guest links do not receive HTML sources or live pages. Normal notes, shapes and arrows remain visible; page anchors can appear as empty shapes. Never store real credentials or customer data. Reopen the studio to get another editor's changes. Stale saves are refused. Copy your unsaved work before reloading. **History** opens a previous revision as a draft; save to keep a new revision.

**Files** accepts an HTML file as a draft, or a JSON array of screens as an atomic import. Importing matching IDs with different content fails instead of replacing existing work. Use the JSON export to move the latest sources and actions to another drawing. Duplicating a drawing also copies its screen revisions. Standard canvas exports do not include sources. Keep database backups for history. Download HTML exports a restricted static preview. User scripts, external resources, authentication, payment and arbitrary browser navigation are not supported. Use packaged raster data images and self-contained CSS. Source can include unsupported markup, but the preview only reconstructs supported elements. Do not execute untrusted source outside the preview.

A drawing supports up to 128 screens and 32 MiB of current content. Each screen supports 1.5 MiB of content per revision and at most 256 revisions within a 32 MiB history budget. Save before closing the browser: recovery across editor remounts is limited to eight member/drawing pairs in tab memory. It does not survive reloading the document.

## MCP

Use `list_html_frames` with a drawing ID for the inventory, placement IDs and coordinates, `read_html_frame` for a specific screen and `validate_html_flow` with a start ID for structural checks. `propose_html_frame` takes the drawing ID, a screen UUID, the base revision (zero for a new screen) and full content. Supply `note` for a short native explanation with an arrow. Apply saves the revision and the member tab places it on the canvas. Verify the scene separately with `read_drawing`: an interrupted tab can save a revision before the placement syncs. The member reviews the source in the drawing and chooses Apply or Discard. This shares the pending slot with drawing edits. Verify with `get_drawing_edit` and read the revision again. No screen proposal should run user code.
