import classes from './DropOverlay.module.css';

export function DropOverlay() {
  return (
    <div className={classes.overlay}>
      <div className={classes.box}>Drop to add to Watch Later</div>
    </div>
  );
}
