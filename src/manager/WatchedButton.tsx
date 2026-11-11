// The eye button on a card or row: marks the video watched, or not watched again.
import { ActionIcon, Tooltip } from '@mantine/core';
import { IconEye, IconEyeCheck } from '@tabler/icons-react';

export function WatchedButton({ watched, title, onClick, className }: { watched: boolean; title: string; onClick: () => void; className?: string }) {
  const label = watched ? `Mark as not watched: ${title}` : `Mark as watched: ${title}`;
  return (
    <Tooltip label={watched ? 'Watched — click to unmark (W)' : 'Mark as watched (W)'} openDelay={400}>
      <ActionIcon
        className={className}
        data-on={watched}
        variant={watched ? 'filled' : 'default'}
        color={watched ? 'teal' : 'gray'}
        size="md"
        radius="xl"
        aria-label={label}
        aria-pressed={watched}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
      >
        {watched ? <IconEyeCheck size={16} /> : <IconEye size={16} />}
      </ActionIcon>
    </Tooltip>
  );
}
