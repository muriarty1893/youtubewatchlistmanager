import { Group, Notification, Text } from '@mantine/core';
import { useEffect, useState, type ReactNode } from 'react';

const AUTO_CLOSE_MS = 6000;

/** A message bottom right that closes itself after 6 s (not while hovered). */
export function Toast({ text, tone = 'teal', onClose, action, ...rest }: { text: string; tone?: 'teal' | 'red'; onClose: () => void; action?: ReactNode } & Record<`data-${string}`, unknown>) {
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (hovered) return;
    const t = setTimeout(onClose, AUTO_CLOSE_MS);
    return () => clearTimeout(t);
  }, [text, hovered, onClose]);
  return (
    <Notification
      {...rest}
      color={tone}
      withCloseButton
      closeButtonProps={{ 'aria-label': 'Dismiss' }}
      onClose={onClose}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      radius="md"
      withBorder
    >
      <Group justify="space-between" wrap="nowrap" gap="sm">
        <Text size="sm">{text}</Text>
        {action}
      </Group>
    </Notification>
  );
}
