import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import markdownit from 'markdown-it';
import { compareVersions, findHeadlessShell, headlessMode } from '../src/pdf/browser.ts';
import { fitScale, lengthToPx, parseMargins, printableWidthPx } from '../src/pdf/layout.ts';
import { buildPage, stripTaskLinks, type PageParts } from '../src/pdf/page.ts';
import { taskListPlugin } from '../src/markdown/taskLists.ts';
import { allowRequest, isInside } from '../src/pdf/guard.ts';
import { sign, verify } from '../src/session.ts';

test('converts CSS lengths to CSS pixels', () => {
	assert.equal(lengthToPx('1in'), 96);
	assert.equal(lengthToPx('25.4mm'), 96);
	assert.equal(lengthToPx('2.54cm'), 96);
	assert.equal(lengthToPx('72pt'), 96);
	assert.equal(lengthToPx('12'), 12);
	assert.equal(lengthToPx(' 10PX '), 10);
	assert.equal(lengthToPx('1em'), undefined);
	assert.equal(lengthToPx('-5mm'), undefined);
	assert.equal(lengthToPx(''), undefined);
});

test('reads margins like the CSS margin shorthand', () => {
	assert.deepEqual(parseMargins('20mm'), { top: '20mm', right: '20mm', bottom: '20mm', left: '20mm' });
	assert.deepEqual(parseMargins('1in 0.75in'), { top: '1in', right: '0.75in', bottom: '1in', left: '0.75in' });
	assert.deepEqual(parseMargins('1in 2in 3in'), { top: '1in', right: '2in', bottom: '3in', left: '2in' });
	assert.deepEqual(parseMargins('1mm 2mm 3mm 4mm'), { top: '1mm', right: '2mm', bottom: '3mm', left: '4mm' });
	assert.equal(parseMargins(''), undefined);
	assert.equal(parseMargins('1mm 2mm 3mm 4mm 5mm'), undefined);
	assert.equal(parseMargins('20mm auto'), undefined);
});

test('measures the width between the margins', () => {
	const margins = parseMargins('1in')!;
	assert.equal(printableWidthPx('Letter', margins), 6.5 * 96);
	assert.ok(Math.abs(printableWidthPx('A4', parseMargins('20mm')!) - 170 * 96 / 25.4) < 1e-9);
});

test('scales the page down only when the column is wider than the paper allows', () => {
	assert.equal(fitScale(600, 500), 1);
	assert.equal(fitScale(600, 600), 1);
	assert.equal(fitScale(600, 800), 0.75);
	assert.equal(fitScale(600, undefined), 1);
	assert.equal(fitScale(600, 0), 1);
	assert.equal(fitScale(10, 1000), 0.1);
});

test('turns clickable checkboxes into plain ones, keeping their class', () => {
	const md = markdownit();
	taskListPlugin(md, { toggleHref: (_env, meta) => `vscode://saurabh.folio/toggle?line=${meta.line}&k=1` });
	const html = md.render('- [ ] open\n- [x] done\n');
	assert.match(html, /<a class="folio-task"/);
	const stripped = stripTaskLinks(html);
	assert.doesNotMatch(stripped, /<a |vscode:/);
	assert.match(stripped, /<span class="folio-task"><input type="checkbox" class="task-list-item-checkbox" tabindex="-1" aria-hidden="true"><\/span> open/);
	assert.match(stripped, /<span class="folio-task"><input [^>]* checked><\/span> done/);
});

function parts(overrides: Partial<PageParts> = {}): PageParts {
	return {
		body: '<h1 id="t">T</h1>',
		lineCount: 3,
		styles: ['file:///ext/a.css', 'file:///ext/b.css'],
		scripts: [{ src: 'file:///ext/preview.js' }, { src: 'file:///other/m.js', type: 'module' }],
		baseHref: 'file:///docs/notes.md',
		rootProperties: { '--vscode-editor-font-family': "'Fira Code', monospace", '--markdown-font-size': '' },
		bodyClasses: ['vscode-light'],
		nonce: 'abc123',
		...overrides,
	};
}

test('builds the preview page: stylesheets in order, scripts with the nonce, a base for relative links', () => {
	const html = buildPage(parts());
	assert.ok(html.indexOf('href="file:///ext/a.css"') < html.indexOf('href="file:///ext/b.css"'));
	assert.match(html, /<script src="file:\/\/\/ext\/preview\.js" nonce="abc123" charset="UTF-8"><\/script>/);
	assert.match(html, /<script type="module" src="file:\/\/\/other\/m\.js" nonce="abc123"/);
	assert.match(html, /<base href="file:\/\/\/docs\/notes\.md">/);
	assert.match(html, /<div class="markdown-body" dir="auto"><h1 id="t">T<\/h1><div class="code-line" data-line="3"><\/div><\/div>/);
	assert.match(html, /<body class="vscode-body vscode-light"/);
});

test('allows only its own scripts to run', () => {
	const html = buildPage(parts());
	assert.match(html, /script-src 'nonce-abc123'/);
	assert.match(html, /default-src 'none'/);
	const scripts = html.match(/<script\b[^>]*>/g) ?? [];
	assert.ok(scripts.length >= 3);
	assert.ok(scripts.every((tag) => tag.includes('nonce="abc123"')));
});

test('sets theme properties on <html>, escaped, and skips empty ones', () => {
	const html = buildPage(parts());
	assert.match(html, /<html style="--vscode-editor-font-family: 'Fira Code', monospace;">/);
	const quoted = buildPage(parts({ rootProperties: { '--x': '"A" <b>' } }));
	assert.match(quoted, /<html style="--x: &quot;A&quot; &lt;b&gt;;">/);
});

function install(root: string, build: string, unpacked: string, file = 'chrome-headless-shell'): string {
	const dir = path.join(root, 'chrome-headless-shell', build, unpacked);
	fs.mkdirSync(dir, { recursive: true });
	const exe = path.join(dir, file);
	fs.writeFileSync(exe, '');
	return exe;
}

test('compares versions numerically', () => {
	assert.ok(compareVersions('158.0.8127.36', '154.0.8037.57') > 0);
	assert.ok(compareVersions('100.0.10', '100.0.9') > 0);
	assert.equal(compareVersions('1.2', '1.2.0'), 0);
});

test('finds the newest Chrome Headless Shell across install folders', (t) => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-browser-'));
	t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
	const home = path.join(tmp, 'home');
	const cache = path.join(tmp, 'cache');
	assert.equal(findHeadlessShell([home, cache]), undefined);

	install(cache, 'linux-154.0.8037.57', 'chrome-headless-shell-linux64');
	const newest = install(home, 'linux-158.0.8127.36', 'chrome-headless-shell-linux64');
	install(home, 'linux-99.0.1', 'chrome-headless-shell-linux64');
	// A version folder without the executable is skipped.
	fs.mkdirSync(path.join(cache, 'chrome-headless-shell', 'linux-200.0.0', 'chrome-headless-shell-linux64'), { recursive: true });
	assert.equal(findHeadlessShell([home, cache]), newest);

	const win = install(path.join(tmp, 'win'), 'win64-150.0.1', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
	assert.equal(findHeadlessShell([path.join(tmp, 'win')]), win);
});

test('runs Chrome Headless Shell in shell mode and other Chromes in new headless mode', () => {
	assert.equal(headlessMode('/x/chrome-headless-shell-linux64/chrome-headless-shell'), 'shell');
	assert.equal(headlessMode('C:\\x\\chrome-headless-shell.exe'.replace(/\\/g, '/')), 'shell');
	assert.equal(headlessMode('/usr/bin/google-chrome'), true);
});

test('accepts a source URI only with the signature this session made for it', () => {
	const uri = 'file:///notes/a.md';
	assert.ok(verify(uri, sign(uri)));
	assert.ok(!verify('file:///home/me/.bashrc', sign(uri)));
	assert.ok(!verify(uri, sign(uri, 'another-session')));
	assert.ok(!verify(uri, undefined));
	assert.ok(!verify(uri, ''));
	assert.ok(!verify(uri, 42));
});

test('tells whether a file is inside a folder', () => {
	assert.ok(isInside('/docs/a.png', '/docs'));
	assert.ok(isInside('/docs', '/docs'));
	assert.ok(isInside('/docs/img/a.png', '/docs/'));
	assert.ok(!isInside('/docs-private/a.png', '/docs'));
	assert.ok(!isInside('/etc/passwd', '/docs'));
	assert.ok(!isInside('/docs/../etc/passwd', '/docs'));
});

test('lets the printed page load what the preview may load, and nothing else', () => {
	const page = 'file:///tmp/folio-pdf-x/page.html';
	const roots = ['/home/me/notes', '/home/me/.vscode-server/extensions/saurabh.folio-2.1.0'];
	const resource = (url: string) => allowRequest({ url, navigatesPage: false }, page, roots);
	assert.ok(resource('file:///home/me/notes/img/a.png'));
	assert.ok(resource('file:///home/me/.vscode-server/extensions/saurabh.folio-2.1.0/media/folio.css'));
	assert.ok(resource('https://example.com/a.png'));
	assert.ok(resource('data:image/png;base64,AAAA'));
	assert.ok(!resource('file:///home/me/.ssh/id_rsa'));
	assert.ok(!resource('file:///home/me/notes/../.ssh/id_rsa'));
	assert.ok(!resource('file:///home/me/notes-old/a.png'));
	assert.ok(!resource('http://example.com/a.png'));
	assert.ok(!resource('ftp://example.com/a'));
	assert.ok(!resource('not a url'));
});

test('lets the printed page navigate only to itself', () => {
	const page = 'file:///tmp/folio-pdf-x/page.html';
	const navigate = (url: string) => allowRequest({ url, navigatesPage: true }, page, ['/home/me/notes']);
	assert.ok(navigate(page));
	assert.ok(!navigate('file:///home/me/notes/other.html'));
	assert.ok(!navigate('file:///home/me/.ssh/id_rsa'));
	assert.ok(!navigate('https://example.com/'));
});
