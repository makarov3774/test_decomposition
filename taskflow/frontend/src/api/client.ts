export const TOKEN_KEY = "taskflow_token";

const API_BASE = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");

export class ApiError extends Error {
  status: number;
  detail: unknown;
  body: unknown;

  constructor(status: number, detail: unknown, body?: unknown) {
    super(formatDetail(detail, status));
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.body = body;
  }
}

function formatDetail(detail: unknown, status: number): string {
  if (typeof detail === "string" && detail.length > 0) return detail;
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => {
        if (typeof item === "object" && item !== null && "msg" in item) {
          return String((item as { msg: unknown }).msg);
        }
        return String(item);
      })
      .filter(Boolean);
    if (messages.length > 0) return messages.join("; ");
  }
  if (detail && typeof detail === "object" && "message" in detail) {
    return String((detail as { message: unknown }).message);
  }
  return `Request failed with status ${status}`;
}

export type ApiOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  token?: string | null;
};

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { body, token: explicitToken, headers: rawHeaders, ...rest } = options;
  const headers = new Headers(rawHeaders);

  if (body !== undefined && !(body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  const token =
    explicitToken !== undefined ? explicitToken : localStorage.getItem(TOKEN_KEY);
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let serializedBody: BodyInit | undefined;
  if (body !== undefined) {
    if (
      typeof body === "string" ||
      body instanceof FormData ||
      body instanceof Blob ||
      body instanceof URLSearchParams
    ) {
      serializedBody = body as BodyInit;
    } else {
      serializedBody = JSON.stringify(body);
    }
  }

  const url = `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
  const response = await fetch(url, {
    ...rest,
    headers,
    body: serializedBody,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");
  let payload: unknown = undefined;
  if (isJson) {
    try {
      payload = await response.json();
    } catch {
      payload = undefined;
    }
  } else {
    const text = await response.text();
    payload = text.length > 0 ? text : undefined;
  }

  if (!response.ok) {
    const detail =
      payload && typeof payload === "object" && "detail" in payload
        ? (payload as { detail: unknown }).detail
        : payload;
    throw new ApiError(response.status, detail, payload);
  }

  return payload as T;
}

export function get<T>(path: string, options?: ApiOptions): Promise<T> {
  return api<T>(path, { ...options, method: "GET" });
}

export function post<T>(path: string, body?: unknown, options?: ApiOptions): Promise<T> {
  return api<T>(path, { ...options, method: "POST", body });
}

export function patch<T>(path: string, body?: unknown, options?: ApiOptions): Promise<T> {
  return api<T>(path, { ...options, method: "PATCH", body });
}

export function put<T>(path: string, body?: unknown, options?: ApiOptions): Promise<T> {
  return api<T>(path, { ...options, method: "PUT", body });
}

export function del<T = void>(path: string, options?: ApiOptions): Promise<T> {
  return api<T>(path, { ...options, method: "DELETE" });
}

export const http = { get, post, patch, put, delete: del };
