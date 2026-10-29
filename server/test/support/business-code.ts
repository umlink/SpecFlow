let sequence = 0;

export function fixtureCode(kind: 'R' | 'T' | 'I'): string {
  sequence += 1;
  return `FIXTURE-${kind}-${sequence}`;
}
