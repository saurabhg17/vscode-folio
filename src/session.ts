/**
 * A key Folio generates when it starts, for telling what Folio rendered from what a document or
 * a web page made up. Task links carry it; a preview's source URI carries a signature made with it.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_KEY = randomBytes(18).toString('base64url');

/** A signature of `value` that only this session can produce. */
export function sign(value: string, key: string = SESSION_KEY): string {
	return createHmac('sha256', key).update(value).digest('base64url');
}

export function verify(value: string, signature: unknown, key: string = SESSION_KEY): boolean {
	if (typeof signature !== 'string') {
		return false;
	}
	const expected = Buffer.from(sign(value, key));
	const given = Buffer.from(signature);
	return expected.length === given.length && timingSafeEqual(expected, given);
}
