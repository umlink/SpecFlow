// SDKs and cookies use seconds; database expiry timestamps use milliseconds.
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;
export const REFRESH_TOKEN_TTL_MS = REFRESH_TOKEN_TTL_SECONDS * 1000;
export const REFRESH_COOKIE_NAME = 'aiflow_refresh';
export const CSRF_COOKIE_NAME = 'aiflow_csrf';
export const AUTH_COOKIE_PATH = '/api/auth';
export const JWT_ISSUER = 'aiflow';
export const JWT_AUDIENCE = 'aiflow-web';
