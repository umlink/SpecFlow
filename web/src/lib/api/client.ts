import createClient from 'openapi-fetch';
import type { paths } from './schema';

export const apiClient = createClient<paths>({
  baseUrl: window.location.origin,
  credentials: 'same-origin',
});

// Generated paths already contain /api, so the base URL contains only the origin.
