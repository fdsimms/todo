/**
 * Whose request this is, for the sign-in rate limits.
 *
 * Fly's proxy names the caller in `Fly-Client-IP`. `X-Forwarded-For` can't
 * stand in for it there: its last entry is an address Fly gave the app, not the
 * caller's, so with `trust proxy` at one hop `req.ip` is the same for everybody
 * and one caller's attempts use up everyone's allowance.
 *
 * The header is believed only on Fly, where nothing reaches the app except
 * through that proxy. Anywhere else it is a line any caller can write, and a new
 * value on each request would be a fresh allowance each time, so there it is
 * `req.ip`, as Express works it out.
 *
 * An IPv6 caller still has to be cut down to its subnet (`ipKeyGenerator` in
 * server.ts), since one connection usually holds a whole block of addresses.
 */
import { isIP } from 'node:net';

/** Set by Fly on every machine it runs. */
export function onFly(env: Record<string, string | undefined> = process.env): boolean {
  return !!env.FLY_APP_NAME;
}

export function clientAddress(
  flyClientIp: string | undefined,
  requestIp: string | undefined,
  isFly: boolean
): string {
  const named = flyClientIp?.trim();
  if (isFly && named && isIP(named) !== 0) return named;
  // No address at all is a socket that has already closed. One shared key for
  // those is the strict answer, and nobody is there to read it.
  return requestIp ?? 'unknown';
}
