/**
 * The page Chrome prints: VS Code's Markdown preview page, rebuilt outside VS Code.
 *
 * It follows the preview's own template (markdown-language-features' `renderDocument`): the same
 * `.markdown-body` wrapper, the stylesheets every extension contributes to the preview in the same
 * order, and their preview scripts. VS Code's own preview scripts are left out, since they only
 * talk to the editor. A content security policy like the preview's lets only those scripts run.
 */

export interface PageParts {
	/** HTML from `markdown.api.render`. */
	body: string;
	/** Line count of the source, for the trailing marker the preview also adds. */
	lineCount: number;
	/** Stylesheet URLs, in the order the preview loads them. */
	styles: string[];
	/** Scripts, in the order the preview loads them; `type` as the contributing extension declares it. */
	scripts: Array<{ src: string; type?: string }>;
	/** URL of the source document, so relative links and images resolve as in the preview. */
	baseHref: string;
	/** CSS custom properties for `<html>`, which a webview gets from VS Code's theme and settings. */
	rootProperties: Record<string, string>;
	/** Classes for `<body>` besides `vscode-body`. */
	bodyClasses: string[];
	/** Random token that marks the page's own scripts as the only ones allowed to run. */
	nonce: string;
}

function escapeAttr(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Turns each clickable checkbox into a plain one. In the preview the link toggles the task; in a PDF
 * it would be a dead `vscode://` link. The span keeps the class, so the box sits where it did.
 */
export function stripTaskLinks(html: string): string {
	return html.replace(
		/<a class="folio-task" href="[^"]*" title="[^"]*" role="checkbox" aria-checked="(true|false)">(<input [^>]*>)<\/a>/g,
		'<span class="folio-task">$2</span>',
	);
}

export function buildPage(parts: PageParts): string {
	const style = Object.entries(parts.rootProperties)
		.filter(([, value]) => value !== '')
		.map(([name, value]) => `${name}: ${value};`)
		.join(' ');
	const csp = [
		"default-src 'none'",
		`script-src 'nonce-${parts.nonce}'`,
		"style-src file: https: data: 'unsafe-inline'",
		'font-src file: https: data:',
		'img-src file: https: data:',
		'media-src file: https: data:',
	].join('; ');
	const styles = parts.styles
		.map((href) => `<link rel="stylesheet" type="text/css" href="${escapeAttr(href)}">`)
		.join('\n');
	// Preview scripts may expect the webview API; give them one that goes nowhere.
	const stub = `<script nonce="${parts.nonce}">window.acquireVsCodeApi = () => ({ postMessage() {}, getState() {}, setState() {} });</script>`;
	const scripts = parts.scripts
		.map(({ src, type }) => {
			const typeAttr = type ? ` type="${escapeAttr(type)}"` : '';
			return `<script${typeAttr} src="${escapeAttr(src)}" nonce="${parts.nonce}" charset="UTF-8"></script>`;
		})
		.join('\n');
	const bodyClass = ['vscode-body', ...parts.bodyClasses].join(' ');
	return `<!DOCTYPE html>
<html style="${escapeAttr(style)}">
<head>
<meta http-equiv="Content-type" content="text/html;charset=UTF-8">
<meta http-equiv="Content-Security-Policy" content="${escapeAttr(csp)}">
${styles}
<base href="${escapeAttr(parts.baseHref)}">
</head>
<body class="${escapeAttr(bodyClass)}" data-vscode-theme-kind="vscode-light">
<div class="markdown-body" dir="auto">${stripTaskLinks(parts.body)}<div class="code-line" data-line="${parts.lineCount}"></div></div>
${stub}
${scripts}
</body>
</html>
`;
}
