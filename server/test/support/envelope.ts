import type { NestFastifyApplication } from '@nestjs/platform-fastify';

type JsonCapable = { json: <T>() => T };
const originals = new WeakMap<object, <T>() => T>();

/**
 * Integration tests read business payloads; the transport envelope is asserted
 * once in envelope.integration-spec.ts. This keeps the many existing DTO parse
 * sites focused on domain behavior while still exercising the real HTTP layer.
 */
export function installEnvelopePayloadReader(app: NestFastifyApplication): void {
  const inject = app.inject.bind(app);
  app.inject = (async (...args: Parameters<typeof inject>) => {
    const response = await inject(...args);
    // bind() erases the generic signature; the boundary is test-only and explicit.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
    const original = response.json.bind(response) as <T>() => T;
    originals.set(response, original);
    (response as unknown as JsonCapable).json = <T>() => {
      const body = original<{ success?: boolean; data?: T }>();
      return (body && body.success === true ? body.data : body) as T;
    };
    return response;
  }) as typeof app.inject;
}

/** Reads the real wire body even after the payload reader is installed. */
export function rawJson<T>(response: object): T {
  const original = originals.get(response);
  if (!original) throw new Error('Envelope payload reader is not installed for this response.');
  return original<T>();
}
