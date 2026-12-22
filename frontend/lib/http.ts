// "/" means this site's own origin: the host proxies /api to the backend (API_PROXY_TARGET).
export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000").replace(/\/+$/, "");
const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"];
let csrfToken = "";

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export function setCsrfToken(token: string) {
  csrfToken = token;
}

async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_BASE_URL}${path}`, { ...init, credentials: "include" });
  } catch (exc) {
    if (exc instanceof DOMException && exc.name === "AbortError") throw exc;
    throw new ApiError("The server could not be reached. Check your connection and try again.", 0);
  }
}

async function refreshCsrfToken() {
  const response = await send("/api/auth/csrf", { cache: "no-store" });
  if (!response.ok) throw new ApiError(await errorMessage(response), response.status);
  csrfToken = String((await response.json()).csrf_token);
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method || "GET").toUpperCase();
  const writes = !SAFE_METHODS.includes(method);
  if (writes && !csrfToken) await refreshCsrfToken();
  const attempt = () => {
    const headers = new Headers(init.headers);
    if (writes) headers.set("X-CSRF-Token", csrfToken);
    return send(path, { ...init, headers });
  };
  let response = await attempt();
  // Another tab may have replaced the token. A refused write changed nothing, so one retry is safe.
  if (writes && response.status === 403 && /csrf/i.test(await errorMessage(response.clone()))) {
    await refreshCsrfToken();
    response = await attempt();
  }
  if (response.status === 401 && typeof window !== "undefined") {
    csrfToken = "";
    window.dispatchEvent(new Event("claimops:session-expired"));
  }
  return response;
}

/** The API's own explanation, or a readable one when a gateway answered with something else. */
export async function errorMessage(response: Response): Promise<string> {
  try {
    const { detail } = await response.json();
    if (typeof detail === "string" && detail) return detail;
  } catch {
    // Gateways answer with HTML; the status decides the message.
  }
  if (response.status === 413) return "The file is larger than the server accepts.";
  if (response.status === 429) return "Too many requests. Wait a few minutes and try again.";
  if ([502, 503, 504].includes(response.status)) return "The server is starting up or temporarily unavailable. Try again in a minute.";
  return `The request failed (${response.status}). Try again.`;
}

export async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) throw new ApiError(await errorMessage(response), response.status);
  try {
    return await response.json() as T;
  } catch {
    throw new ApiError("The server sent an unreadable response. Try again.", response.status);
  }
}
