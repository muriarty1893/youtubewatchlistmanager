import type { ListMark } from './listMarks';
import classes from './ListMarks.module.css';

/** Small squares in the colors of the lists a video is in; their names in the tooltip. */
export function ListMarks({ marks }: { marks: ListMark[] }) {
  if (marks.length === 0) return null;
  const names = marks.map((m) => m.name).join(', ');
  return (
    <span className={classes.marks} role="img" aria-label={`In ${names}`} title={`In ${names}`}>
      {marks.map((m) => (
        <span key={m.name} className={classes.mark} style={{ background: m.color }} />
      ))}
    </span>
  );
}
