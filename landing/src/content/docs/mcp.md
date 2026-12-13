---
title: "Excaliself MCP: connect Claude, ChatGPT, and other AI clients"
description: Connect an MCP client to search, create, export and edit drawings. By default, you review proposals before they change the canvas.
---

Excaliself has an [MCP](https://modelcontextprotocol.io) server at `/api/mcp`.
Your AI client brings the model, so the instance needs no LLM API key.

## Optional direct HTML editing

By default, assistants propose edits. A self-hoster can authorize **one OAuth grant on one Team drawing** to save HTML screens and change their layout without clicking Apply. This is standing permission, not a confirmation per call. Anyone controlling that connection can change those screens and their placement. Layout changes have no tab undo step. Back up the drawing and its screen revisions first.

Set `MCP_HTML_GRANT_ID` to the verified connection's `oauth_grants.id` (not a token, client name or user ID), and `MCP_HTML_DRAWING_ID` to the Team drawing ID. Confirm the member and client before enabling it. Restart the app and refresh tool discovery. Static access tokens, other grants and Private drawings cannot use this exception. Remove either setting and restart to disable it, or revoke the grant in Settings. Reauthorizing creates a different grant.

1. Read `list_html_frames`. Use `write_html_frame` with `drawingId`, `frameId`, `base` and complete `content`. Use a new UUID and base 0 to create, or read the current revision before editing. A stale base is rejected.
2. Call `layout_html_frames` with `drawingId`, `placements` (each with `frameId`, `x`, `y`, `width` and optional `note`) and `links` (each with `from` and `to` screen IDs in that selection). This places or moves screens and adds arrows. Omitted screens and links are not deleted. Navigation uses screen actions, not arrows.
3. Check `list_html_frames` again. The two calls commit separately. If layout fails, check the scene before retrying layout, not the source write. Reload the tab if a source change is not visible.

## Connect a client

In Excaliself, open **Settings**, then **AI assistants**. Each assistant has a
row: click **Connect** and follow the steps. Most clients sign in with OAuth:
they open an Excaliself page where you sign in and click **Allow**. You need
no token.

## Claude

This works in Claude on the web, on desktop, and on mobile.

1. Under **AI assistants**, click **Connect** on the Claude row, then
   **Add to Claude**. Claude opens its **Add custom connector** dialog with
   the name and URL filled in. Click **Continue**.
2. Keep **OAuth** as the sign-in method, choose
   **Automatic registration (DCR)**, and click **Add**.
3. When Excaliself opens, sign in if you need to, with your password or
   single sign-on, and click **Allow**.

To add it by hand instead, open **Customize**, then **Connectors** in Claude,
click **+ Add**, then **Add custom connector**, and enter the URL
`https://<your instance>/api/mcp`. Then follow steps 2 and 3.

Anthropic's servers connect to your instance, not your browser. The instance
must be on the public internet over HTTPS on the standard port 443, with an
IPv4 address. Claude can't connect to a URL with another port, such as
`https://draw.example.com:8443`. If a firewall stands in front of it, allow
Claude's IP range `160.79.104.0/21`.
When the instance runs on plain HTTP, on a private address, or on another
port, the settings page says that Claude can't reach it.

## ChatGPT

OpenAI lets you add a custom MCP server on the web only. Full tool access
needs a Business, Enterprise, or Edu plan. On other plans, ChatGPT may limit
the server to read tools. On Business plans, only workspace admins and
owners can add one. On Enterprise and Edu, admins choose who can.

1. Under **AI assistants**, click **Connect** on the ChatGPT row, and copy
   the server URL.
2. In ChatGPT, open **Plugins**. Click **+**, then **Add custom MCP server**.
3. Name it Excaliself, paste the URL, and choose **OAuth**.
4. Accept the warning, click **Create as a plugin**, and install it. When
   Excaliself opens, click **Allow**.

Like Claude, ChatGPT connects from its own servers, so the instance must be
on public HTTPS.

## Claude Code

Claude Code signs in with OAuth too, and it also works with an instance on
your own network:

```bash
claude mcp add --transport http excaliself https://draw.example.com/api/mcp
```

Then run `/mcp` in Claude Code, choose **excaliself**, and sign in.

## Other clients

For clients that use Streamable HTTP, the URL is
`https://<your instance>/api/mcp`. A client that supports OAuth with
dynamic client registration signs in by itself.

Otherwise, create an access token: under **AI assistants**, click
**New token** in **Access tokens**. Copy the token: you see it only once.
Then send the header `Authorization: Bearer <token>`. For Claude Code:

```bash
claude mcp add --transport http excaliself https://draw.example.com/api/mcp \
  --header "Authorization: Bearer exs_..."
```

Claude Desktop can also connect through
[`mcp-remote`](https://www.npmjs.com/package/mcp-remote), which needs Node.
Open **Settings**, then **Developer**, then **Edit Config**, add this to
`claude_desktop_config.json`, and restart Claude Desktop:

```json
{
  "mcpServers": {
    "excaliself": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://draw.example.com/api/mcp",
        "--header",
        "Authorization:${AUTH_HEADER}"
      ],
      "env": { "AUTH_HEADER": "Bearer exs_..." }
    }
  }
}
```

## Try it in preview mode

In [preview mode](/docs/environment/#previews), the instance has a public
access token for the example admin: `exs_preview-mode-public-token`. Use it
to try a client, or to let an MCP inspector list the tools, with no sign-in:

```bash
docker run -d --rm --name excaliself-preview -p 127.0.0.1:3000:3000 -e PREVIEW_MODE=true ghcr.io/maciekzygmunt/excaliself
claude mcp add --transport http excaliself-preview http://localhost:3000/api/mcp \
  --header "Authorization: Bearer exs_preview-mode-public-token"
```

Only preview mode makes this token. Other instances refuse it. Stop the
preview with `docker stop excaliself-preview`.

### Over stdio

With `MCP_STDIO=true`, the preview also serves MCP on its standard input and
output, so your client starts the container itself and stops it when it
quits. For Claude Code:

```bash
claude mcp add excaliself-preview -- docker run -i --rm -p 127.0.0.1:3000:3000 -e PREVIEW_MODE=true -e MCP_STDIO=true ghcr.io/maciekzygmunt/excaliself
```

For Claude Desktop, in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "excaliself-preview": {
      "command": "docker",
      "args": [
        "run", "-i", "--rm", "-p", "127.0.0.1:3000:3000",
        "-e", "PREVIEW_MODE=true", "-e", "MCP_STDIO=true",
        "ghcr.io/maciekzygmunt/excaliself"
      ]
    }
  }
}
```

The client acts as the example admin. To watch its drawings appear live,
open `http://localhost:3000/preview/login`. Without the `-p` option, the
client still works, but you can't open the app.

## Tools

- `list_drawings`, `search_drawings`, and `list_folders` find drawings, with
  their space and folder.
- `read_drawing` describes a drawing: its shapes, text, and what the arrows
  connect. It does not send the raw Excalidraw JSON.
- `export_drawing` exports a drawing as a PNG or SVG image, for example to put
  it in your documentation. `export_scene` exports it as an `.excalidraw`
  file. See [Export a drawing](#export-a-drawing).
- `create_drawing` makes a new drawing in your private space or in Team,
  optionally in a folder. Use Team library items on their own or combine them
  with shapes, arrows, and a Mermaid flowchart.
  Mermaid `style` lines color the nodes (`fill` and `stroke`, as hex or named colors).
- `import_scene` makes a new drawing from a `.excalidraw` file, as
  Excalidraw's **Save to file** writes it, with its images. It takes an
  optional name, space, and folder, like `create_drawing`. The whole call can
  be up to 4 MB. The server refuses a scene that Excalidraw can't open, and
  tells the client why. Images that the file does not carry show as
  placeholders.
- `list_library_items` lists the items in your [Team library](/docs/team-library/):
  each item's ID, name, element types, a text sample, and size. To place copies,
  pass `libraryItems: [{ id, x, y }]` to `create_drawing` or `edit_drawing`.
  `x` and `y` set the top-left corner of each copy. Items with images can't
  be placed, because the library does not keep image files.
- `edit_drawing` proposes a change to an existing drawing: shapes, text, and
  arrows to add, change, or remove, and images to add. Nothing changes until
  you click **Apply**.
  See [Change a drawing](#change-a-drawing). `get_drawing_edit` tells the
  client whether you applied it.
- `create_folder` makes a folder in your private space or in Team, optionally
  inside another folder.
- `move_drawing` moves a drawing into a folder, or to the top of its space. A
  drawing cannot move between your private space and Team.
- `trash_drawing` and `trash_folder` move a drawing, or a folder with
  everything in it, to the trash. `restore_drawing` and `restore_folder` take
  them out again.
- `list_comments` reads a drawing's [comment threads](/docs/comments/), with
  the shape each one is pinned to. `add_comment` starts a thread on a shape
  or on the drawing, `reply_to_comment` replies, and `resolve_comment`
  resolves or reopens a thread. Comments appear at once, shown as yours
  "via" the client's name.

## Change a drawing

Ask your AI client for a change, for example "Add a CDN in front of the API".
The client reads the drawing and proposes the change. The drawing does not
change yet.

The client can also place items from your Team library, for example "Add a
login form made from the library's buttons". Each copy keeps its groups, labels,
and arrows. The library item does not change.

The client can add images too, for example a screenshot or a picture it made,
and point arrows and text at them. It sends each image in the call as a data
URL: PNG, JPEG, GIF, WebP, SVG, BMP, ICO, or AVIF, up to 2 MB each. The whole
call can be up to 4 MB, and a drawing holds up to 20 MB of images. The server
does not download images from links. Most AI clients write the image out as
text, so this works best for small images and SVG.

1. Open the drawing in Excaliself. The client gives you its link. If the
   drawing is open already, the proposal shows at once.
2. A card shows a preview of the drawing after the change: new elements in
   green, changed ones in blue, and removed ones in red. Click the preview to
   open it larger, on a canvas you can zoom and pan but not edit.
3. Click **Apply** or **Discard**.

On **Apply**, your browser makes the change on your canvas, as if you drew
it. Everyone with the drawing open sees it live, and you can undo it with
<kbd>⌘Z</kbd> or <kbd>Ctrl Z</kbd>. The client learns whether you applied or
discarded it.

- Only you see the card, in each of your tabs on that drawing. Other members
  and guests see the change only after you apply it.
- If someone changes the same shapes before you click **Apply**, nothing is
  applied. The client reads the drawing again and proposes the change again.
- A proposal expires after 30 minutes. A new proposal for the same drawing
  replaces the old one. Proposals are kept in memory, so a restart of the
  instance drops them, and nothing changes.

## Export a drawing

Ask your AI client for an image, for example "Put the System overview drawing
in the README as an SVG". The image looks like Excalidraw's own
**Export image**:

- **PNG** (the default) is a bitmap that every client can show. It has twice
  the drawing's size by default, so it stays sharp on high-density screens.
  A PNG can be at most 4096 × 4096 pixels.
- **SVG** stays sharp at any size. It contains the drawing's fonts, so its text
  looks the same everywhere, also in an `<img>` tag. Because of the fonts, a
  small drawing is still about 40 KB.

A PNG has no emoji font, so each emoji in its text becomes a space. A sign
that the text's font does not have, such as an arrow, comes from one of
Excalidraw's other fonts. An SVG leaves emoji to the viewer's system font.

The client can also ask for dark mode, a transparent background, more or less
space around the drawing, and a different size.

The image comes back to the client as an attachment. Claude Code saves it to a
file and copies it where you want it.

### As an `.excalidraw` file

Ask for the drawing as a file, for example "Save the System overview drawing
as an .excalidraw file in docs/". The file is the same as what Excalidraw's
**Save to file** writes, so Excalidraw, excalidraw.com, and Excaliself's
[import](/docs/import/) open it. If someone has the drawing open, the file
has their latest changes.

Images are left out unless the client asks for them: their elements stay in
the file, but show as missing images. With images, the file holds them as
base64 text and can get large. A file can be at most 10 MB.

## Access

A token or a connected app acts as you: it sees what you see, and it can
trash what you can trash. It can create drawings and folders, and move
drawings between folders, and read and write comments. It cannot change what
is in a drawing until you click **Apply**, and it cannot delete anything for good: trashed items stay
in **Trash** for 30 days,
where any member who can see them can restore them. Under **Settings**, then
**AI assistants**, disconnect an assistant or revoke a token at any time.
When an admin deletes a member, that member's tokens and apps stop working.
