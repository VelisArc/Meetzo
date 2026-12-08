/**
 * Meetzo Web - API Client
 *
 * Centralized API client for all backend interactions.
 * Handles authentication, error handling, and request/response management.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL || "https://api.meetzo.online";

/**
 * Get the full API URL for a given path
 */
// Authenticated fetch with retry/timeout lives in the data layer (it needs the
// session store), but feature modules reasonably expect both helpers here.
export { apiFetch } from "./database";

export function getApiUrl(path: string): string {
  // Remove leading slash if present
  const cleanPath = path.startsWith("/") ? path.slice(1) : path;

  // For static export, use production API URL
  return `${API_URL}/${cleanPath}`;
}

/**
 * API response types
 */
export interface ApiResponse<T> {
  data: T;
  error?: string;
  status: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  total?: number;
  hasMore: boolean;
  limit: number;
  offset: number;
  nextCursor?: string;
}

/**
 * Make an authenticated API request
 */
export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const url = getApiUrl(path);

  const response = await fetch(url, {
    ...options,
    credentials: "include"
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: response.statusText }));
    throw new Error(error.error || `API request failed: ${response.status}`);
  }

  return response.json();
}

/**
 * Make a POST request with JSON body
 */
export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

/**
 * Make a PUT request with JSON body
 */
export async function apiPut<T>(path: string, body: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

/**
 * Make a PATCH request with JSON body
 */
export async function apiPatch<T>(path: string, body: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

/**
 * Make a DELETE request
 */
export async function apiDelete<T>(path: string): Promise<T> {
  return apiRequest<T>(path, {
    method: "DELETE"
  });
}