// The keyboard shortcuts panel (the ? key, or the header's keyboard button).
import { Group, Kbd, Modal, Stack, Table, Text } from '@mantine/core';
import { MAIN_SHORTCUTS, TRIAGE_SHORTCUTS, type Shortcut } from './shortcutList';

function ShortcutTable({ title, rows }: { title: string; rows: Shortcut[] }) {
  return (
    <Stack gap={6}>
      <Text size="xs" fw={600} c="dimmed" tt="uppercase" style={{ letterSpacing: '0.06em' }}>
        {title}
      </Text>
      <Table verticalSpacing={6} horizontalSpacing="xs">
        <Table.Tbody>
          {rows.map(([keys, action]) => (
            <Table.Tr key={action}>
              <Table.Td w={150}>
                <Group gap={4} wrap="nowrap">
                  {keys.map((k) => (
                    <Kbd key={k} size="xs">
                      {k}
                    </Kbd>
                  ))}
                </Group>
              </Table.Td>
              <Table.Td>
                <Text size="sm">{action}</Text>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Stack>
  );
}

export function ShortcutsModal({ opened, onClose, lists }: { opened: boolean; onClose: () => void; lists: boolean }) {
  const main = lists ? MAIN_SHORTCUTS : MAIN_SHORTCUTS.filter(([, a]) => a !== 'Add selected to a list');
  const triage = lists ? TRIAGE_SHORTCUTS : TRIAGE_SHORTCUTS.filter(([k]) => k[0] !== '1–9' && k[0] !== 'L');
  return (
    <Modal opened={opened} onClose={onClose} title="Keyboard shortcuts" centered radius="lg" size="lg" closeButtonProps={{ 'aria-label': 'Close' }}>
      <Stack gap="lg">
        <ShortcutTable title="Main screen" rows={main} />
        <ShortcutTable title="Triage" rows={triage} />
      </Stack>
    </Modal>
  );
}
