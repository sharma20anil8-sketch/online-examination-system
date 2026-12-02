import crypto from "node:crypto";

export function logInfo(event: string, meta: Record<string, unknown> = {}) {
  console.log(
    JSON.stringify({
      level: "info",
      event,
      timestamp: new Date().toISOString(),
      ...meta,
    })
  );
}

/**
 * Logs structured error context server-side and returns a safe referenceId
 * for HTTP 500 error payloads (ERR-05, Architecture Section 14).
 */
export function logError(
  event: string,
  error: unknown,
  meta: Record<string, unknown> = {}
): string {
  const referenceId = crypto.randomUUID().slice(0, 8);
  console.error(
    JSON.stringify({
      level: "error",
      referenceId,
      event,
      timestamp: new Date().toISOString(),
      message: error instanceof Error ? error.message : String(error),
      ...meta,
    })
  );
  return referenceId;
}
