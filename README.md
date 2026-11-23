# Folio — Markdown Preview

Folio improves VS Code's built-in Markdown preview (open with `Ctrl+Shift+V`, or `Ctrl+K V` beside the editor) instead of replacing it, so the preview's scroll sync, link handling and keyboard shortcuts stay as they are.

## Features

- **Typography.** A bundled serif text face (Source Serif 4, so every platform renders the same), a book-length text column, headings on a LaTeX-like scale, code marked by your editor font alone with no tinted background, and booktabs-style tables: heavy rules top and bottom, a light rule under the header, no grid. A table written with an empty header row (`| | |` above `|---|---|`) is shown without a header. It sits on top of [Markdown Preview GitHub Styling](https://marketplace.visualstudio.com/items?itemName=bierner.markdown-preview-github-styles), which is installed with it and supplies the colours.
- **Table of contents.** A panel on the left of the preview lists the document's headings, `#` to `###` by default; clicking one scrolls to it. The button at the panel's top collapses it to a small icon and opens it again. Drag its right edge to resize it (or focus the edge and use the arrow keys); double-click the edge to reset the width. In a narrow preview it starts collapsed and opens over the text.
- **Clickable task lists.** `- [ ]` and `- [x]` items render as checkboxes. Clicking one checks or unchecks the task in the source file and saves it.
- **Mermaid diagrams.** ` ```mermaid ` blocks render as diagrams at their natural size on the white page, with Mermaid 12. A broken diagram shows Mermaid's error and its source in place of the diagram.
- **Save as PDF.** Right-click the preview and choose **Save as PDF** to print the document as the preview shows it, to a PDF beside the Markdown file. See [Saving as PDF](#saving-as-pdf).

## Clicking a checkbox the first time

The preview cannot talk to extensions directly, so each checkbox is a `vscode://saurabh.folio/…` link that VS Code routes to Folio. The first click shows *"Allow 'Folio — Markdown Preview' extension to open this URI?"*. Tick **Do not ask me again for this extension** and choose **Open**. To skip the prompt entirely, add this to your settings:

```json
"extensions.confirmedUriHandlerExtensionIds": ["saurabh.folio"]
```

If the file changed since the preview last refreshed, the click is ignored with a warning rather than flipping the wrong task.

Each link carries a random key that Folio generates when it starts, so a `vscode://saurabh.folio/…` link from a web page or email cannot edit your files, even after you have told VS Code to stop asking. A preview drawn before VS Code's extension host restarted has stale keys; refresh it if a click is refused.

## Saving as PDF

Right-click anywhere in the preview and choose **Save as PDF**; the command is also in the editor's **…** menu and in the Command Palette (**Folio: Save as PDF**). `notes.md` is saved as `notes.pdf` beside it, overwriting an earlier export; an untitled file asks where to save.

The preview is drawn by Chromium, so the PDF is printed by Chrome from the same HTML, stylesheets and scripts: same fonts, same tables, same Mermaid diagrams, same line breaks. When the text column is wider than the space between the margins, the page is scaled down rather than the text rewrapped. On paper the contents panel becomes the PDF's bookmarks, links look like plain text (they still work), checkboxes are no longer links, and Chrome keeps each heading on the page of the text it introduces. A preview that follows a dark editor theme prints in GitHub's light colours, unless `markdown-preview-github-styles.colorTheme` is set to `dark`.

Chrome runs where Folio runs: on a Remote-SSH or WSL window that is the remote machine, and the PDF is written there.

A document's own HTML can do no more in Chrome than in the preview: its scripts do not run, local files load only from the document's folder, the workspace folders (in a trusted workspace) and the folders of extensions that style the preview, and the page cannot be navigated away from what is being printed.

### Installing Chrome

Folio uses Chrome Headless Shell, Google's build of Chrome for printing and testing. Install it once, from your home folder:

```sh
cd ~ && npx @puppeteer/browsers install chrome-headless-shell@stable
```

Folio picks the newest copy in `~/chrome-headless-shell` or `~/.cache/puppeteer/chrome-headless-shell`. To use another Chrome or Chromium, set `folio.pdf.browserPath`.

### Ubuntu 23.10 and later: the sandbox

Ubuntu's AppArmor stops a browser without a profile from starting its sandbox, and the save fails with *"Chrome could not start its sandbox"*. Give Chrome Headless Shell the same profile Ubuntu ships for Google Chrome (`/etc/apparmor.d/chrome`):

```sh
sudo tee /etc/apparmor.d/chrome-headless-shell >/dev/null <<'PROFILE'
# Lets Chrome Headless Shell, installed with `npx @puppeteer/browsers`, start its sandbox.
abi <abi/4.0>,
include <tunables/global>

profile chrome-headless-shell @{HOME}/{,.cache/puppeteer/}chrome-headless-shell/*/chrome-headless-shell-linux64/chrome-headless-shell flags=(unconfined) {
  userns,

  include if exists <local/chrome-headless-shell>
}
PROFILE
sudo apparmor_parser -r /etc/apparmor.d/chrome-headless-shell
```

The path pattern covers later versions installed the same way. Folio never turns Chrome's sandbox off.

## Settings

| Setting | Default | Effect |
| --- | --- | --- |
| `folio.lineLength` | `85` | Approximate characters per line in the text column. `0` lets the text fill the preview. |
| `folio.toc.enabled` | `true` | Show the table of contents panel. |
| `folio.toc.levels` | `3` | Deepest heading level listed, from `1` to `6`: `3` lists `#`, `##` and `###` headings. |
| `folio.tasks.clickable` | `true` | Make checkboxes clickable. When off they render read-only. |
| `folio.tasks.saveAfterToggle` | `true` | Save after a toggle. A file that already had unsaved changes is never saved automatically. |
| `folio.mermaid.enabled` | `true` | Render Mermaid blocks. |
| `folio.mermaid.theme` | `default` | Mermaid theme. A `%%{init: {'theme': 'forest'}}%%` line in a diagram overrides it. |
| `folio.pdf.paperSize` | `A4` | Paper for **Save as PDF**: `A4`, `Letter`, `Legal`, `A3` or `A5`. |
| `folio.pdf.margins` | `20mm` | Page margins, like CSS `margin`: one length for every side, two for top and bottom then the sides, or four clockwise from the top. Units `mm`, `cm`, `in`, `pt`, `px`. |
| `folio.pdf.browserPath` | empty | Chrome to print with. Empty uses the newest Chrome Headless Shell in `~/chrome-headless-shell` or `~/.cache/puppeteer`. |
| `markdown.preview.typographer` | `true` (VS Code's own default is `false`) | VS Code's setting, switched on by Folio: the preview shows “curly quotes”, `--` as –, `---` as —, `...` as … and `(c)` as ©. Code is left alone and the file itself is never changed. Set it to `false` to turn it off. |

## Extensions Folio replaces

Disable these if installed; Folio warns once on start-up when it finds them:

- `bierner.markdown-checkbox` (read-only checkboxes)
- `bierner.markdown-mermaid` (Mermaid with pan/zoom boxes)
- `saurabh.markdown-preview-typography` (Folio's own predecessor)

## Install

```sh
code --install-extension folio-2.1.0.vsix
```

On a Remote-SSH or WSL window, install it from the Extensions view (**…** → **Install from VSIX…**) so it lands on the remote side, where the Markdown preview runs.

## Build

```sh
npm install
npm test            # unit tests (node:test)
npm run build       # dist/extension.js and dist/preview.js
npm run package     # typecheck, test, production build, then folio-<version>.vsix
```
