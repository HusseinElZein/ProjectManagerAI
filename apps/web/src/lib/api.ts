/** Thin fetch wrapper. Errors carry the server's machine-readable code and details. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function isApiError(error: unknown, code?: string): error is ApiError {
  return error instanceof ApiError && (code === undefined || error.code === code);
}

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('The server cannot be reached. Is the container running?', 0, 'NETWORK');
  }
  const text = await response.text();
  let data: Record<string, any> | null = null;
  try {
    data = text ? (JSON.parse(text) as Record<string, any>) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = data?.error as { message?: string; code?: string; details?: unknown } | undefined;
    throw new ApiError(error?.message ?? `Request failed (${response.status}).`, response.status, error?.code ?? `HTTP_${response.status}`, error?.details);
  }
  return data as T;
}

export const projectQuery = (project: string) => `project=${encodeURIComponent(project)}`;
