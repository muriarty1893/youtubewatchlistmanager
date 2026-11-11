// Settings (the header's gear): how lists sync and move, and the layout.
import { Button, Modal, Progress, SegmentedControl, Select, Stack, Switch, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { IconKeyboard } from '@tabler/icons-react';
import { ARCHIVE_NAME, type AppState, type Controller } from '../app/controller';

export interface SettingsModalProps {
  opened: boolean;
  onClose: () => void;
  controller: Controller;
  state: AppState;
  onShortcuts: () => void;
}

export function SettingsModal({ opened, onClose, controller, state, onShortcuts }: SettingsModalProps) {
  const s = state.settings;
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  useEffect(() => {
    if (opened) void controller.syncUsage().then(setUsage);
  }, [opened, controller]);
  const kb = (n: number) => `${Math.ceil(n / 1024)} KB`;
  const built = typeof __WLM_BUILD__ === 'string' ? new Date(__WLM_BUILD__) : null;
  const version = typeof __WLM_VERSION__ === 'string' ? __WLM_VERSION__ : null;
  const commit = typeof __WLM_COMMIT__ === 'string' ? __WLM_COMMIT__ : null;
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
            <Switch
              label="Archive videos I mark as watched"
              description="They move to the archive list and leave Watch Later and your other lists, once YouTube has them in the archive. Off: they only get the Watched mark."
              checked={s.archiveWatched}
              onChange={(e) => controller.setSettings({ archiveWatched: e.currentTarget.checked })}
            />
            {s.archiveWatched && (
              <Select
                label="Archive list"
                aria-label="Archive list"
                comboboxProps={{ withinPortal: true }}
                value={s.archiveListId !== null && state.lists.some((l) => l.id === s.archiveListId) ? s.archiveListId : ''}
                onChange={(v) => controller.setSettings({ archiveListId: v ? v : null })}
                allowDeselect={false}
                data={[
                  { value: '', label: `${ARCHIVE_NAME} (made when first needed)` },
                  ...state.lists.filter((l) => l.title.toLocaleLowerCase('tr') !== ARCHIVE_NAME.toLocaleLowerCase('tr')).map((l) => ({ value: l.id, label: l.title })),
                ]}
              />
            )}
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
        <Stack gap={6}>
          <Text size="sm" fw={500}>
            Sync to your other computers
          </Text>
          <Text size="xs" c="dimmed">
            Bookmarks, notes and tags, custom orders, sorts, list layout and pins, imported lists, watched marks and these settings follow you through
            Chrome sync (same Google account in Chrome, with sync and Extensions on). Lists and their videos live on YouTube.
          </Text>
          <Text size="xs" c="dimmed">
            Changes from another computer arrive on their own, usually within seconds (Chrome decides when; sometimes a minute or two). Refresh picks
            them up right away.
          </Text>
          {usage !== null ? (
            <>
              <Progress value={(usage.used / usage.quota) * 100} color={usage.used / usage.quota > 0.85 ? 'red' : 'teal'} aria-label="Sync storage used" />
              <Text size="xs" c="dimmed">{`${kb(usage.used)} of ${kb(usage.quota)} used`}</Text>
            </>
          ) : (
            <Text size="xs" c="dimmed">
              Not available here.
            </Text>
          )}
        </Stack>
        <Button variant="subtle" color="gray" leftSection={<IconKeyboard size={16} />} onClick={onShortcuts} style={{ alignSelf: 'flex-start' }}>
          Keyboard shortcuts
        </Button>
        <Stack gap={2}>
          <Text size="sm" fw={600} data-version>
            {version ? `Version ${version}` : 'Development build'}
            {commit ? ` · ${commit}` : ''}
          </Text>
          {built && (
            <Text size="xs" c="dimmed">
              {`Built ${built.toLocaleString()} — use the same version on every computer.`}
            </Text>
          )}
        </Stack>
      </Stack>
    </Modal>
  );
}
