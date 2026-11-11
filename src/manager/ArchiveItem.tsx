// The watched archive, at the bottom of the side panel like a trash can: open it, or drop videos
// on it to mark them watched (which moves them there).
import { NavLink, Text } from '@mantine/core';
import { IconArchive } from '@tabler/icons-react';
import { useState } from 'react';
import { ARCHIVE_NAME, archiveListOf, type AppState, type Controller } from '../app/controller';
import { ROW_DRAG_TYPE } from './dnd';
import { fmt } from './format';
import classes from './Sidebar.module.css';

export function ArchiveItem({ controller, state }: { controller: Controller; state: AppState }) {
  const [over, setOver] = useState(false);
  const archive = archiveListOf(state);
  const src = state.source;
  return (
    <div className={classes.archive}>
      <NavLink
        component="button"
        className={classes.listItem}
        data-drop={over ? 'in' : undefined}
        active={archive !== undefined && src.kind === 'list' && src.id === archive.id}
        label={archive?.title ?? ARCHIVE_NAME}
        description={archive === undefined ? 'Videos you mark watched go here' : undefined}
        leftSection={<IconArchive size={16} />}
        rightSection={<Text size="xs">{archive?.count != null ? fmt(archive.count) : ''}</Text>}
        title={`${archive?.title ?? ARCHIVE_NAME}: drop videos here to mark them watched`}
        onClick={() => (archive ? void controller.openSource({ kind: 'list', id: archive.id }) : undefined)}
        onDragOver={(e) => {
          if (!Array.from(e.dataTransfer.types).includes(ROW_DRAG_TYPE)) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          setOver(false);
          let ids: string[] = [];
          try {
            ids = JSON.parse(e.dataTransfer.getData(ROW_DRAG_TYPE)) as string[];
          } catch {
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          controller.markWatched(ids, true);
        }}
      />
    </div>
  );
}
