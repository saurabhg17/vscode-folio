/**
 * What the page Chrome prints may load: what the preview may load, and nothing more.
 *
 * The preview webview loads local files only from its resource roots (the document's folder, the
 * workspace folders in a trusted workspace, the folders of extensions that style the preview) and
 * never navigates away. Chrome has no such limits, and a document's raw HTML can ask for a file
 * (`<img src="file:///…">`) or navigate (`<meta http-equiv="refresh">`), which would put that file
 * in the PDF. So every request Chrome makes is checked here first.
 */
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Request {
	url: string;
	/** A request to replace the page itself, rather than to load something into it. */
	navigatesPage: boolean;
}

/** Whether `file` is `root` or inside it. Both are absolute paths. */
export function isInside(file: string, root: string): boolean {
	const relative = path.relative(root, file);
	return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * Whether Chrome may make `request` while printing `pageUrl`. Only `pageUrl` itself may be
 * navigated to; resources may be `https:` and `data:` URLs (as the preview's default security
 * allows) or local files under `roots`.
 */
export function allowRequest(request: Request, pageUrl: string, roots: string[]): boolean {
	if (request.navigatesPage) {
		return request.url === pageUrl;
	}
	let url: URL;
	try {
		url = new URL(request.url);
	} catch {
		return false;
	}
	switch (url.protocol) {
		case 'https:':
		case 'data:':
			return true;
		case 'file:': {
			let file: string;
			try {
				file = path.resolve(fileURLToPath(url));
			} catch {
				return false;
			}
			return roots.some((root) => isInside(file, path.resolve(root)));
		}
		default:
			return false;
	}
}
