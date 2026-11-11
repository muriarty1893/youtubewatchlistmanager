// Settings (the header's gear): how lists sync and move, and the layout.
import { Button, Modal, SegmentedControl, Stack, Switch, Text } from '@mantine/core';
import { IconKeyboard } from '@tabler/icons-react';
import type { AppState, Controller } from '../app/controller';

export interface SettingsModalProps {
  opened: boolean;
  onClose: () => void;
  controller: Controller;
  state: AppState;
  onShortcuts: () => void;
}

export function SettingsModal({ opened, onClose, controller, state, onShortcuts }: SettingsModalProps) {
  const s = state.settings;
  return (
    <Modal opened={opened} onClose={onClose} title="Settings" centered radius="lg" closeButtonProps={{ 'aria-label': 'Close' }}>
      <Stack gap="lg">
        {state.listsEnabled && (
          <>
            <Switch
              label="Sync my lists with Watch Later"
              description="Refresh, and coming back to the tab, also check every list for changes made elsewhere. Off: only the open list."
              checked={s.syncLists}
              onChange={(e) => controller.setSettings({ syncLists: e.currentTarget.checked })}
            />
            <Switch
              label="Dragging from Watch Later onto a list moves the videos"
              description="They leave Watch Later once YouTube has confirmed they're in the list. Off: dragging only adds."
              checked={s.dragMoves}
              onChange={(e) => controller.setSettings({ dragMoves: e.currentTarget.checked })}
            />
            <Switch
              label="Add to list starts as a move"
              description="“Also remove from Watch Later” is already on when the Add to list menu opens."
              checked={s.moveByDefault}
              onChange={(e) => controller.setSettings({ moveByDefault: e.currentTarget.checked })}
            />
          </>
        )}
        <Stack gap={6}>
          <Text size="sm" fw={500}>
            Layout
          </Text>
          <SegmentedControl
            aria-label="Layout"
            value={s.view}
            onChange={(v) => controller.setSettings({ view: v as 'grid' | 'list' })}
            data={[
              { value: 'grid', label: 'Grid' },
              { value: 'list', label: 'List' },
            ]}
            style={{ alignSelf: 'flex-start' }}
          />
        </Stack>
        <Button variant="subtle" color="gray" leftSection={<IconKeyboard size={16} />} onClick={onShortcuts} style={{ alignSelf: 'flex-start' }}>
          Keyboard shortcuts
        </Button>
      </Stack>
    </Modal>
  );
}
