/**
 * Page geometry for the PDF: paper sizes, margins, and the scale that keeps the preview's lines.
 *
 * The preview's text column has a fixed width in CSS pixels (`folio.lineLength`), and the line
 * breaks follow from that width. A page narrower than the column would rewrap every paragraph, so
 * the page is scaled down instead until the whole column fits between the margins.
 */

/** CSS pixels per inch, which is how Chrome maps CSS lengths onto paper. */
const PX_PER_IN = 96;

const PX_PER_UNIT: Record<string, number> = {
	px: 1,
	in: PX_PER_IN,
	cm: PX_PER_IN / 2.54,
	mm: PX_PER_IN / 25.4,
	pt: PX_PER_IN / 72,
	pc: PX_PER_IN / 6,
};

export const PAPER_SIZES = {
	A3: { width: '297mm', height: '420mm' },
	A4: { width: '210mm', height: '297mm' },
	A5: { width: '148mm', height: '210mm' },
	Letter: { width: '8.5in', height: '11in' },
	Legal: { width: '8.5in', height: '14in' },
} as const;

export type PaperSize = keyof typeof PAPER_SIZES;

export interface Margins {
	top: string;
	right: string;
	bottom: string;
	left: string;
}

/** Puppeteer accepts a scale from 0.1 to 2. */
const MIN_SCALE = 0.1;

/** A CSS length such as `20mm` in CSS pixels, or undefined when it is not one. Bare numbers are pixels. */
export function lengthToPx(length: string): number | undefined {
	const match = /^(\d+(?:\.\d+)?|\.\d+)(px|in|cm|mm|pt|pc)?$/i.exec(length.trim());
	if (!match) {
		return undefined;
	}
	return Number(match[1]) * PX_PER_UNIT[(match[2] ?? 'px').toLowerCase()];
}

/**
 * Margins written like CSS's `margin` shorthand: one length for all sides, two for top and bottom
 * then left and right, three for top, left and right, bottom, or four clockwise from the top.
 * Undefined when the value is not one to four lengths.
 */
export function parseMargins(value: string): Margins | undefined {
	const parts = value.trim().split(/\s+/).filter(Boolean);
	if (parts.length < 1 || parts.length > 4 || parts.some((part) => lengthToPx(part) === undefined)) {
		return undefined;
	}
	const [top, right = top, bottom = top, left = right] = parts;
	return { top, right, bottom, left };
}

/** Width between the left and right margins, in CSS pixels. */
export function printableWidthPx(paper: PaperSize, margins: Margins): number {
	const width = lengthToPx(PAPER_SIZES[paper].width)!;
	return width - lengthToPx(margins.left)! - lengthToPx(margins.right)!;
}

/**
 * The scale that fits a text column of `columnPx` between the margins: 1 when it already fits or
 * when the column has no fixed width (`undefined`) and simply fills the page.
 */
export function fitScale(printablePx: number, columnPx: number | undefined): number {
	if (columnPx === undefined || !(columnPx > 0) || columnPx <= printablePx) {
		return 1;
	}
	return Math.max(MIN_SCALE, printablePx / columnPx);
}
