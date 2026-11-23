/**
 * Folio: Save as PDF. Prints a Markdown document the way its preview shows it.
 *
 * The preview is a Chromium webview, so the PDF is printed by Chrome from the same HTML (VS Code's
 * own renderer, Folio's plugins included), the same stylesheets and the same preview scripts. The
 * command runs where the extension runs, so on a remote window Chrome and the PDF are on the remote.
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as vscode from 'vscode';
import { verify } from '../session.ts';
import { findHeadlessShell, headlessMode } from './browser.ts';
import { allowRequest } from './guard.ts';
import { fitScale, PAPER_SIZES, parseMargins, printableWidthPx, type PaperSize } from './layout.ts';
import { buildPage } from './page.ts';

export const SAVE_AS_PDF_COMMAND = 'folio.saveAsPdf';

/** VS Code's own preview scripts only talk to the editor, and expect a webview to talk to. */
const BUILTIN_MARKDOWN = 'vscode.markdown-language-features';
/** Wide enough that the text column takes its own width rather than the window's. */
const VIEWPORT_WIDTH = 4000;
const MERMAID_TIMEOUT_MS = 30_000;

/** An error whose message is meant for the user as it stands. */
class UserError extends Error { }

/** Documents being saved, so a second click while one is printing does not start another. */
const saving = new Set<string>();

export function registerSaveAsPdf(): vscode.Disposable {
	return vscode.commands.registerCommand(SAVE_AS_PDF_COMMAND, async (arg: unknown) => {
		try {
			await saveAsPdf(arg);
		} catch (err) {
			void vscode.window.showErrorMessage(`Folio could not save the PDF: ${describe(err)}`);
		}
	});
}

/**
 * The document to print: from the editor title menu a URI, from the preview's right-click menu
 * the context the preview script put on its page, from the Command Palette the active editor.
 * The preview's context is also what a document's own HTML can set, so its URI counts only with
 * the signature Folio rendered next to it.
 */
function sourceOf(arg: unknown): vscode.Uri | undefined {
	if (arg instanceof vscode.Uri) {
		return arg;
	}
	const context = arg as { folioSource?: unknown; folioSignature?: unknown } | undefined;
	if (typeof context?.folioSource === 'string') {
		if (!verify(context.folioSource, context.folioSignature)) {
			throw new UserError('this preview was drawn before Folio last started, or its page names a document Folio did not render. Refresh the preview and try again.');
		}
		return vscode.Uri.parse(context.folioSource, true);
	}
	const doc = vscode.window.activeTextEditor?.document;
	return doc?.languageId === 'markdown' ? doc.uri : undefined;
}

/** `notes.md` → `notes.pdf`, beside it. */
export function pdfBeside(uri: vscode.Uri): vscode.Uri {
	const ext = path.posix.extname(uri.path);
	return uri.with({ path: `${ext ? uri.path.slice(0, -ext.length) : uri.path}.pdf`, query: '', fragment: '' });
}

async function saveAsPdf(arg: unknown): Promise<void> {
	const source = sourceOf(arg);
	if (!source) {
		throw new UserError('open a Markdown file or its preview first.');
	}
	const doc = await vscode.workspace.openTextDocument(source);
	if (doc.languageId !== 'markdown') {
		throw new UserError(`${path.posix.basename(doc.uri.path)} is not a Markdown file.`);
	}
	let target: vscode.Uri | undefined = pdfBeside(doc.uri);
	if (doc.isUntitled || doc.uri.scheme !== 'file') {
		target = await vscode.window.showSaveDialog({ defaultUri: target, filters: { PDF: ['pdf'] } });
		if (!target) {
			return;
		}
	}
	const key = doc.uri.toString();
	if (saving.has(key)) {
		return;
	}
	saving.add(key);
	const name = path.posix.basename(target.path);
	try {
		await vscode.window.withProgress(
			{ location: vscode.ProgressLocation.Notification, title: `Saving ${name}…` },
			() => print(doc, target),
		);
	} finally {
		saving.delete(key);
	}
	const open = 'Open';
	const reveal = 'Reveal in Explorer';
	const choice = await vscode.window.showInformationMessage(`Saved ${name}.`, open, reveal);
	if (choice === open) {
		await vscode.commands.executeCommand('vscode.open', target);
	} else if (choice === reveal) {
		await vscode.commands.executeCommand('revealInExplorer', target);
	}
}

interface Contributions {
	styles: string[];
	scripts: Array<{ src: string; type?: string }>;
	/** Folders of the extensions that contributed them, which the page may load files from. */
	folders: string[];
}

/** The stylesheets and scripts extensions contribute to the preview, in the order VS Code loads them. */
function previewContributions(): Contributions {
	const styles: string[] = [];
	const scripts: Array<{ src: string; type?: string }> = [];
	const folders: string[] = [];
	const local = (uri: vscode.Uri) => uri.scheme === 'file' ? uri.toString() : undefined;
	for (const extension of vscode.extensions.all) {
		const contributes = extension.packageJSON?.contributes ?? {};
		if ((contributes['markdown.previewStyles'] || contributes['markdown.previewScripts']) && extension.extensionUri.scheme === 'file') {
			folders.push(extension.extensionUri.fsPath);
		}
		for (const entry of asArray(contributes['markdown.previewStyles'])) {
			const href = typeof entry === 'string' ? local(vscode.Uri.joinPath(extension.extensionUri, entry)) : undefined;
			if (href) {
				styles.push(href);
			}
		}
		if (extension.id.toLowerCase() === BUILTIN_MARKDOWN) {
			continue;
		}
		for (const entry of asArray(contributes['markdown.previewScripts'])) {
			const file = typeof entry === 'string' ? entry : (entry as { path?: unknown })?.path;
			const type = typeof entry === 'object' ? (entry as { type?: unknown })?.type : undefined;
			const src = typeof file === 'string' ? local(vscode.Uri.joinPath(extension.extensionUri, file)) : undefined;
			if (src) {
				scripts.push({ src, type: typeof type === 'string' ? type : undefined });
			}
		}
	}
	return { styles, scripts, folders };
}

/** Folders the preview may load local files from (its resource roots), besides extensions'. */
function documentFolders(doc: vscode.TextDocument): string[] {
	const folders: string[] = [];
	if (doc.uri.scheme === 'file') {
		folders.push(path.dirname(doc.uri.fsPath));
	}
	if (vscode.workspace.isTrusted) {
		for (const folder of vscode.workspace.workspaceFolders ?? []) {
			if (folder.uri.scheme === 'file') {
				folders.push(folder.uri.fsPath);
			}
		}
	}
	return folders;
}

function asArray(value: unknown): unknown[] {
	return Array.isArray(value) ? value : [];
}

/** What a webview gets from VS Code's settings: the editor font for code, the preview's own font settings. */
function rootProperties(doc: vscode.TextDocument): Record<string, string> {
	const editor = vscode.workspace.getConfiguration('editor', { languageId: 'markdown', uri: doc.uri });
	const preview = vscode.workspace.getConfiguration('markdown.preview', doc.uri);
	const fontSize = Number(preview.get('fontSize'));
	const lineHeight = Number(preview.get('lineHeight'));
	return {
		'--vscode-editor-font-family': String(editor.get('fontFamily') ?? ''),
		'--vscode-editor-font-weight': String(editor.get('fontWeight') ?? ''),
		'--vscode-editor-font-size': `${Number(editor.get('fontSize')) || 14}px`,
		'--markdown-font-family': String(preview.get('fontFamily') ?? ''),
		'--markdown-font-size': Number.isNaN(fontSize) ? '' : `${Math.max(8, fontSize)}px`,
		'--markdown-line-height': Number.isNaN(lineHeight) ? '' : String(Math.max(0.6, lineHeight)),
	};
}

function browserPath(config: vscode.WorkspaceConfiguration): string {
	const configured = config.get<string>('browserPath', '').trim();
	if (configured) {
		return configured.startsWith('~/') ? path.join(os.homedir(), configured.slice(2)) : configured;
	}
	const found = findHeadlessShell([os.homedir(), path.join(os.homedir(), '.cache', 'puppeteer')]);
	if (!found) {
		throw new UserError('no Chrome found. Install one with `npx @puppeteer/browsers install chrome-headless-shell@stable` in your home folder, or set `folio.pdf.browserPath`.');
	}
	return found;
}

async function print(doc: vscode.TextDocument, target: vscode.Uri): Promise<void> {
	const config = vscode.workspace.getConfiguration('folio.pdf', doc.uri);
	const paper = config.get<string>('paperSize', 'A4') as PaperSize;
	if (!(paper in PAPER_SIZES)) {
		throw new UserError(`\`folio.pdf.paperSize\` "${paper}" is not one of ${Object.keys(PAPER_SIZES).join(', ')}.`);
	}
	const marginSetting = config.get<string>('margins', '20mm');
	const margins = parseMargins(marginSetting);
	if (!margins) {
		throw new UserError(`\`folio.pdf.margins\` "${marginSetting}" is not one to four lengths such as \`20mm\` or \`1in 0.75in\`.`);
	}
	const printable = printableWidthPx(paper, margins);
	if (printable <= 0) {
		throw new UserError(`\`folio.pdf.margins\` "${marginSetting}" leaves no room on ${paper} paper.`);
	}
	const executable = browserPath(config);

	const body = await vscode.commands.executeCommand<string>('markdown.api.render', doc);
	const editor = vscode.workspace.getConfiguration('editor', { languageId: 'markdown', uri: doc.uri });
	const { styles, scripts, folders } = previewContributions();
	const html = buildPage({
		body,
		lineCount: doc.lineCount,
		styles,
		scripts,
		baseHref: doc.uri.scheme === 'file' ? doc.uri.toString() : pathToFileURL(os.homedir() + path.sep).href,
		rootProperties: rootProperties(doc),
		bodyClasses: ['vscode-light', ...(editor.get<string>('wordWrap', 'off') !== 'off' ? ['wordWrap'] : [])],
		nonce: crypto.randomBytes(16).toString('base64url'),
	});

	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-pdf-'));
	try {
		const file = path.join(dir, 'page.html');
		await fs.writeFile(file, html, 'utf8');
		const roots = [...documentFolders(doc), ...folders];
		const pdf = await printFile(executable, pathToFileURL(file).href, roots, paper, margins, printable);
		await vscode.workspace.fs.writeFile(target, pdf);
	} finally {
		await fs.rm(dir, { recursive: true, force: true });
	}
}

async function printFile(
	executable: string,
	url: string,
	roots: string[],
	paper: PaperSize,
	margins: NonNullable<ReturnType<typeof parseMargins>>,
	printablePx: number,
): Promise<Uint8Array> {
	const { launch } = await import('puppeteer-core');
	const browser = await launch({ executablePath: executable, headless: headlessMode(executable) });
	try {
		const page = await browser.newPage();
		await page.setViewport({ width: VIEWPORT_WIDTH, height: 1000 });
		await page.emulateMediaType('print');
		await page.setRequestInterception(true);
		page.on('request', (request) => {
			if (request.isInterceptResolutionHandled()) {
				return;
			}
			const allowed = allowRequest({ url: request.url(), navigatesPage: request.isNavigationRequest() }, url, roots);
			void (allowed ? request.continue() : request.abort('blockedbyclient')).catch(() => undefined);
		});
		await page.goto(url, { waitUntil: 'load' });
		try {
			// Folio's preview script replaces each placeholder's source with the drawn diagram.
			await page.waitForFunction(
				() => !document.querySelector('div.folio-mermaid > pre.folio-mermaid-source'),
				{ timeout: MERMAID_TIMEOUT_MS },
			);
		} catch {
			throw new UserError(`Mermaid diagrams were still not drawn after ${MERMAID_TIMEOUT_MS / 1000} seconds.`);
		}
		// The column's own width, or undefined when it has none and fills the page.
		const columnPx = await page.evaluate(() => {
			const column = document.querySelector('.github-markdown-content') ?? document.querySelector('.markdown-body');
			if (!column) {
				return undefined;
			}
			const style = getComputedStyle(column);
			if (style.maxWidth === 'none') {
				return undefined;
			}
			return column.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
		});
		// Every navigation away is refused above; this is the last check before the page is printed.
		if (page.url() !== url) {
			throw new UserError('the document tried to replace the page being printed.');
		}
		return await page.pdf({
			width: PAPER_SIZES[paper].width,
			height: PAPER_SIZES[paper].height,
			margin: margins,
			scale: fitScale(printablePx, columnPx),
			printBackground: true,
			outline: true,
			tagged: true,
		});
	} finally {
		await browser.close();
	}
}

function describe(err: unknown): string {
	if (err instanceof UserError) {
		return err.message;
	}
	const message = err instanceof Error ? err.message : String(err);
	if (/No usable sandbox/i.test(message)) {
		return 'Chrome could not start its sandbox. On Ubuntu 23.10 and later, AppArmor blocks it for a browser without a profile; see "Save as PDF" in Folio\'s README for the profile to add.';
	}
	return message;
}
