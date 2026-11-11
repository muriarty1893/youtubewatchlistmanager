// A bookmark line between videos: its name, drag to move it, rename or delete it from its menu.
import { ActionIcon, Menu } from '@mantine/core';
import { IconBookmark, IconDots, IconPencil, IconTrash } from '@tabler/icons-react';
import { memo } from 'react';
import classes from './DividerLine.module.css';

/** Divider drags carry the divider's id. */
export const DIVIDER_DRAG_TYPE = 'application/x-wlm-divider';

export interface DividerLineProps {
  id: string;
  name: string;
  top: number;
  height: number;
  /** it can be dragged elsewhere (the custom order is shown, unfiltered) */
  movable: boolean;
  dropBefore: boolean;
  onRename: (id: string) => void;
  onDelete: (id: string) => void;
}

export const DividerLine = memo(function DividerLine({ id, name, top, height, movable, dropBefore, onRename, onDelete }: DividerLineProps) {
  return (
    <div
      className={classes.line}
      style={{ transform: `translateY(${top}px)`, height }}
      role="separator"
      aria-label={`Bookmark: ${name}`}
      data-divider-id={id}
      data-drop-before={dropBefore}
    >
      <span
        className={classes.label}
        draggable={movable}
        data-handle
        title={movable ? 'Drag to move this bookmark' : name}
        onDragStart={(e) => {
          e.stopPropagation();
          e.dataTransfer.setData(DIVIDER_DRAG_TYPE, id);
          e.dataTransfer.effectAllowed = 'move';
        }}
      >
        <IconBookmark size={14} />
        <span className={classes.name}>{name}</span>
      </span>
      <Menu position="bottom-end">
        <Menu.Target>
          <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Bookmark menu: ${name}`}>
            <IconDots size={14} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item leftSection={<IconPencil size={14} />} onClick={() => onRename(id)}>
            Rename…
          </Menu.Item>
          <Menu.Item leftSection={<IconTrash size={14} />} color="red" onClick={() => onDelete(id)}>
            Delete bookmark
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </div>
  );
});
