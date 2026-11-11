import { Badge, Tooltip } from '@mantine/core';

/** "2×": the video is in more than one place; where, in the tooltip. */
export function DupBadge({ places }: { places: string[] }) {
  if (places.length < 2) return null;
  const counts = new Map<string, number>();
  for (const p of places) counts.set(p, (counts.get(p) ?? 0) + 1);
  const where = [...counts].map(([p, n]) => (n > 1 ? `${p} (${n}×)` : p)).join(', ');
  return (
    <Tooltip label={`In ${where}`} openDelay={200}>
      <Badge size="xs" variant="light" color="orange" aria-label={`In ${places.length} places: ${where}`} data-dup>
        {`${places.length}×`}
      </Badge>
    </Tooltip>
  );
}
