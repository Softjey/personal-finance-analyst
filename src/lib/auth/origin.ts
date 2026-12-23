/**
 * CSRF guard for state-changing routes: the browser-set `Origin` must be this site (or `APP_URL`).
 * Returns a 403 response to send back, or null when the request is fine.
 */
export const requireSameOrigin = (request: Request): Response | null => {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  try {
    if (origin) {
      const { host: originHost, origin: normalized } = new URL(origin);
      if (originHost === host) return null;
      if (process.env.APP_URL && normalized === new URL(process.env.APP_URL).origin) return null;
    }
  } catch {
    // A malformed Origin is rejected below.
  }
  return Response.json({ error: "forbidden_origin" }, { status: 403 });
};
