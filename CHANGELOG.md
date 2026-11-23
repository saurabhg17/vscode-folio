# Changelog

## Unreleased

- **Save as PDF**, from the preview's right-click menu, the editor's **…** menu or the Command Palette: Chrome prints the document from the preview's own HTML, stylesheets and scripts, to a PDF beside the Markdown file, with the headings as bookmarks. Settings `folio.pdf.paperSize`, `folio.pdf.margins` and `folio.pdf.browserPath`.

## 2.1.0

- Table of contents panel on the left of the preview, collapsible and resizable, listing headings down to `folio.toc.levels` (default 3). `folio.toc.enabled` turns it off.
- A table whose header row is empty renders without a header, so no rule is drawn under an empty first row.

## 2.0.0

- Renamed from Markdown Preview Typography to Folio.
- Clickable task-list checkboxes that edit the source file.
- Mermaid 12 diagram rendering at natural size, with inline error reporting.
- Declares its dependency on `bierner.markdown-preview-github-styles`.

## 1.0.1

- Typography stylesheet for the built-in Markdown preview.
