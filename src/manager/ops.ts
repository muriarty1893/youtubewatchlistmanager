import type { Operation } from '../app/types';

/** Items YouTube confirmed, or that needed nothing (already gone / already there). */
export const progressOf = (op: Operation) => op.items.filter((i) => i.state === 'confirmed' || i.state === 'already').length;
