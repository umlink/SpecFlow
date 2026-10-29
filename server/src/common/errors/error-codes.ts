/** Cross-domain Problem Details codes. Domain-specific codes stay in their modules. */
export const commonErrorCodes = {
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  FIELD_VALIDATION: 'FIELD_VALIDATION',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  STATE_CONFLICT: 'STATE_CONFLICT',
  DEPENDENCY_UNAVAILABLE: 'DEPENDENCY_UNAVAILABLE',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  HTTP_ERROR: 'HTTP_ERROR',
} as const;

export type CommonErrorCode = (typeof commonErrorCodes)[keyof typeof commonErrorCodes];
