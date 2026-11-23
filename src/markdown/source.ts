/**
 * markdown-it plugin: records which document a preview shows, for the preview's right-click menu.
 *
 * A command run from that menu receives the `data-vscode-context` of the element clicked and of its
 * ancestors. A preview can switch to another document without reloading its page, and only the
 * rendered HTML travels with the switch, so the render carries the document's URI in a hidden
 * element and the preview script copies it onto `<body>`.
 *
 * The document's own HTML can set `data-vscode-context` too, and an element's context overrides
 * its ancestors'. So the URI travels with a signature made with Folio's session key, which a
 * document cannot know, and the command refuses a URI whose signature does not match.
 */
import type { MarkdownIt } from 'markdown-it';

export const SOURCE_CLASS = 'folio-source';

export interface SourceOptions {
	/** The URI of the document being rendered, or undefined when the render is not of a document. */
	source(env: unknown): string | undefined;
	/** The signature that vouches for the URI. */
	sign(source: string): string;
}

export function sourcePlugin(md: MarkdownIt, options: SourceOptions): void {
	const render = md.renderer.render;
	md.renderer.render = (tokens, opts, env) => {
		const html = render.call(md.renderer, tokens, opts, env);
		const source = options.source(env);
		return source === undefined
			? html
			: `<div class="${SOURCE_CLASS}" data-source="${md.utils.escapeHtml(source)}" ` +
				`data-signature="${md.utils.escapeHtml(options.sign(source))}" hidden></div>\n${html}`;
	};
}
