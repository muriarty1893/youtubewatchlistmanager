import classes from './DropOverlay.module.css';

/** Shown while links are dragged over the app; with a list open they go to that list too. */
export function DropOverlay({ listName }: { listName?: string | undefined }) {
  return (
    <div className={classes.overlay}>
      <div className={classes.box}>{listName ? `Drop to add to Watch Later and to ${listName}` : 'Drop to add to Watch Later'}</div>
    </div>
  );
}
