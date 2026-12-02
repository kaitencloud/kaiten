/** Expose no run state unless the server confirms this actor is in a sandbox. */
export function decodeDemoStatus(value: unknown) {
  const status = value as Record<string, unknown> | null | undefined;
  if (
    typeof status?.is_demo !== 'boolean' ||
    typeof status.seeded !== 'boolean' ||
    typeof status.seeding !== 'boolean'
  ) {
    throw new Error('Invalid demo status response');
  }
  if (!status.is_demo) return 'notSandbox';
  if (status.seeding) return 'running';
  return status.seeded ? 'seeded' : 'notSeeded';
}
