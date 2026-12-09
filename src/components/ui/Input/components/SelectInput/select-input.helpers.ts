export function sameSelectedIds(first: readonly string[], second: readonly string[]) {
  if (first === second) return true;
  const firstIds = new Set(first);
  const secondIds = new Set(second);
  return firstIds.size === secondIds.size && [...firstIds].every(id => secondIds.has(id));
}
