const FIRST_UNIT_BYTES = 100 * 1024;
const NEXT_UNIT_BYTES = 200 * 1024;

export function creditUnitsForBytes(bytes: number): number {
  if (bytes <= FIRST_UNIT_BYTES) return 1;
  const extra = bytes - FIRST_UNIT_BYTES;
  return 1 + Math.ceil(extra / NEXT_UNIT_BYTES);
}
