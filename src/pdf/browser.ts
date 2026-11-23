/**
 * Finds the Chrome that prints the PDF.
 *
 * `npx @puppeteer/browsers install chrome-headless-shell@stable` installs into
 * `<dir>/chrome-headless-shell/<platform>-<version>/chrome-headless-shell-<platform>/` under the
 * folder it ran in (Puppeteer itself uses `~/.cache/puppeteer`). The newest version found wins.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

const PRODUCT = 'chrome-headless-shell';

/** Compares dotted version numbers such as `158.0.8127.36` numerically. */
export function compareVersions(a: string, b: string): number {
	const pa = a.split('.').map(Number);
	const pb = b.split('.').map(Number);
	for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
		const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
		if (diff !== 0) {
			return diff;
		}
	}
	return 0;
}

function listDirs(dir: string): string[] {
	try {
		return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
	} catch {
		return [];
	}
}

function isFile(file: string): boolean {
	try {
		return fs.statSync(file).isFile();
	} catch {
		return false;
	}
}

/** The newest Chrome Headless Shell installed under any of `roots`, or undefined. */
export function findHeadlessShell(roots: string[]): string | undefined {
	let best: { version: string; file: string } | undefined;
	for (const root of roots) {
		const installs = path.join(root, PRODUCT);
		for (const build of listDirs(installs)) {
			const version = /-(\d+(?:\.\d+)*)$/.exec(build)?.[1];
			if (!version) {
				continue;
			}
			for (const unpacked of listDirs(path.join(installs, build)).filter((d) => d.startsWith(`${PRODUCT}-`))) {
				const file = [PRODUCT, `${PRODUCT}.exe`]
					.map((name) => path.join(installs, build, unpacked, name))
					.find(isFile);
				if (file && (!best || compareVersions(version, best.version) > 0)) {
					best = { version, file };
				}
			}
		}
	}
	return best?.file;
}

/** Chrome Headless Shell runs in Puppeteer's `shell` mode; a full Chrome in its new headless mode. */
export function headlessMode(executable: string): 'shell' | true {
	return path.basename(executable).startsWith(PRODUCT) ? 'shell' : true;
}
