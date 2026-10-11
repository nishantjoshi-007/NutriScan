/**
 * App logger. The only place `console` is allowed (enforced by ESLint `no-console`).
 *
 * Policy:
 * - `debug` and `info` are development-only; they are no-ops in production builds.
 * - `warn` and `error` always log, so device logs from a family member's phone still
 *   carry the failure. When a crash reporter is added, hook it into `error` here.
 * - Never log API keys, image base64 payloads, or full model responses in production.
 */

type LogArgs = unknown[];

const isDev = typeof __DEV__ !== "undefined" && __DEV__;

export const logger = {
  debug: (...args: LogArgs): void => {
    if (isDev) console.log(...args);
  },
  info: (...args: LogArgs): void => {
    if (isDev) console.info(...args);
  },
  warn: (...args: LogArgs): void => {
    console.warn(...args);
  },
  error: (...args: LogArgs): void => {
    console.error(...args);
  },
};

export default logger;
