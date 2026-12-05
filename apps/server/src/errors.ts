/** An error that maps to a specific HTTP status and a stable machine-readable code. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const notFound = (message: string, details?: unknown) => new ApiError(404, 'NOT_FOUND', message, details);
export const badRequest = (message: string, details?: unknown) => new ApiError(400, 'INVALID_INPUT', message, details);
export const conflict = (message: string, code = 'CONFLICT', details?: unknown) => new ApiError(409, code, message, details);
