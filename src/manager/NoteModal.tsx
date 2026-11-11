// A video's note and tags (one video), or tags for several at once.
import { Button, Group, Modal, Stack, TagsInput, Text, Textarea } from '@mantine/core';
import { useEffect, useMemo, useState } from 'react';
import type { AppState, Controller } from '../app/controller';
import { cleanTag, tagCounts } from '../view/query';
import { fmt } from './format';

export interface NoteModalProps {
  /** the videos: one edits its note and tags; several get tags added */
  videos: Array<{ videoId: string; title: string }> | null;
  state: AppState;
  controller: Controller;
  onClose: () => void;
}

export function NoteModal({ videos, state, controller, onClose }: NoteModalProps) {
  const single = videos !== null && videos.length === 1 ? videos[0]! : null;
  const [text, setText] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const allTags = useMemo(() => tagCounts(state.notes).map((t) => t.tag), [state.notes]);

  useEffect(() => {
    if (videos === null) return;
    const n = single ? state.notes[single.videoId] : undefined;
    setText(n?.text ?? '');
    setTags(n?.tags ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videos]);

  const save = () => {
    if (videos === null) return;
    if (single) controller.setNote(single.videoId, { text, tags });
    else controller.tagVideos(videos.map((v) => v.videoId), tags);
    onClose();
  };

  return (
    <Modal opened={videos !== null} onClose={onClose} title={single ? 'Note and tags' : `Tag ${fmt(videos?.length ?? 0)} videos`} centered radius="lg">
      <Stack gap="md">
        <Text size="sm" fw={600} lineClamp={2}>
          {single ? single.title : 'The tags are added to every selected video.'}
        </Text>
        {single && (
          <Textarea
            label="Note"
            placeholder="Why you saved it, where to start, what to look for…"
            rows={5}
            resize="vertical"
            maxLength={2000}
            value={text}
            data-autofocus
            onChange={(e) => setText(e.currentTarget.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save();
            }}
          />
        )}
        <TagsInput
          label="Tags"
          placeholder={tags.length === 0 ? 'Type a tag, then Enter' : ''}
          data={allTags}
          value={tags}
          onChange={(v) => setTags([...new Set(v.map(cleanTag).filter((t) => t !== ''))])}
          clearable
          comboboxProps={{ withinPortal: true }}
          {...(single ? {} : { 'data-autofocus': true })}
          onKeyDown={(e) => e.stopPropagation()}
        />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
