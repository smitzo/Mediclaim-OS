import { ApiError, apiFetch, parseResponse, setCsrfToken } from "./http";

export type AuthSession = {
  tenantId: string;
  companyName: string;
  username: string;
  role: "uploader" | "reviewer" | "administrator";
  demo: boolean;
};

export async function loadSession(): Promise<AuthSession | null> {
  try {
    const response = await apiFetch("/api/me", { cache: "no-store" });
    return response.ok ? normalizeSession(await response.json()) : null;
  } catch { return null; }
}

export function registerCompany(companyName: string, username: string, password: string): Promise<AuthSession> {
  return authenticate("/api/auth/register-company", { company_name: companyName, username, password });
}

export function signInCompany(username: string, password: string): Promise<AuthSession> {
  return authenticate("/api/auth/sign-in", { username, password });
}

export async function signOutCompany() {
  const response = await apiFetch("/api/auth/sign-out", { method: "POST" });
  // 401 means the session had already ended.
  if (!response.ok && response.status !== 401) throw new ApiError("Sign out failed. Try again.", response.status);
  setCsrfToken("");
}

async function authenticate(path: string, body: Record<string, string>): Promise<AuthSession> {
  const response = await apiFetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return normalizeSession(await parseResponse<Record<string, unknown>>(response));
}

function normalizeSession(payload: Record<string, unknown>): AuthSession {
  setCsrfToken(String(payload.csrf_token ?? ""));
  return {
    tenantId: String(payload.tenant_id), companyName: String(payload.company_name), username: String(payload.username),
    role: payload.role as AuthSession["role"], demo: Boolean(payload.demo),
  };
}
