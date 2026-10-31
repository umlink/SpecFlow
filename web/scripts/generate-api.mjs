import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import openapiTS, { astToString } from 'openapi-typescript';

const input = new URL('../openapi.json', import.meta.url);
const output = new URL('../src/lib/api/schema.d.ts', import.meta.url);
const snapshot = await readFile(input);
if (process.argv.includes('--check')) {
  const serverSnapshot = await readFile(new URL('../../server/openapi.json', import.meta.url));
  if (!snapshot.equals(serverSnapshot)) {
    throw new Error(
      'Server and web OpenAPI snapshots differ. Export the server contract, sync web/openapi.json, then run pnpm api:generate.',
    );
  }
}
const digest = createHash('sha256').update(snapshot).digest('hex');
const declarations = astToString(await openapiTS(input));
const result = '// Generated from web/openapi.json; SHA-256: ' + digest + '\n' + declarations;

if (process.argv.includes('--check')) {
  if ((await readFile(output, 'utf8')) !== result) {
    throw new Error('API types are out of date. Run pnpm api:generate.');
  }
} else {
  await writeFile(output, result);
}
