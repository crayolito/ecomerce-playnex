export const ROTATION_ORDER = ["begin", "revoke_existing", "insert_new", "commit", "set_cookie"] as const;
export function assertRotationOrder(steps: string[]): boolean {
  const expected = [...ROTATION_ORDER];
  if (steps.length !== expected.length) return false;
  return steps.every((s, i) => s === expected[i]);
}
