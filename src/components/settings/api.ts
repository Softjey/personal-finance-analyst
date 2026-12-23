export interface ApiResult {
  status: number;
  body: Record<string, unknown>;
}

/** A JSON request to our own API; status 0 when the server could not be reached. */
export const send = async (url: string, method: "POST" | "DELETE", body?: BodyInit | object): Promise<ApiResult> => {
  const payload = body instanceof Blob ? body : body === undefined ? undefined : JSON.stringify(body);
  const response = await fetch(url, {
    method,
    body: payload,
    headers: payload === undefined ? undefined : { "content-type": "application/json" },
  }).catch(() => null);
  if (!response) return { status: 0, body: {} };
  return { status: response.status, body: await response.json().catch(() => ({})) };
};

export const errorKey = (status: number): string => (status === 429 ? "settings.rateLimited" : "settings.error");

/** A full page load, which drops everything that was on screen for the previous account or data. */
export const reloadHome = (): void => window.location.replace("/");
