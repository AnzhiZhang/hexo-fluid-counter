export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

/** Native `/api/v1` error envelope: `{"error":{"code","message"}}`. */
export function nativeError(status: number, code: string, message: string, headers: Record<string, string> = {}): Response {
  return json({ error: { code, message } }, status, headers);
}

/** LeanCloud `/1.1` error envelope: `{"code","error"}`. */
export function leancloudError(status: number, code: number, error: string, headers: Record<string, string> = {}): Response {
  return json({ code, error }, status, headers);
}
