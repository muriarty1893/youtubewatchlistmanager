// Every keyboard shortcut, as the shortcuts panel shows it (keep in step with useShortcuts and TriageView).

export type Shortcut = [keys: string[], action: string];

export const MAIN_SHORTCUTS: Shortcut[] = [
  [['/'], 'Search'],
  [['H'], 'Go to Home'],
  [['j', 'k'], 'Move down / up'],
  [['x'], 'Select or unselect the focused video'],
  [['Shift+j', 'Shift+k'], 'Extend the selection'],
  [['Ctrl+A'], 'Select all matching'],
  [['Esc'], 'Clear the selection'],
  [['Delete'], 'Remove selected (from the open list, in a list)'],
  [['L'], 'Add selected to a list'],
  [['W'], 'Mark the selected (or focused) video watched / not watched'],
  [['N'], 'Note and tags for the selected (or focused) video'],
  [['Menu', 'Shift+F10'], 'Open the menu of the focused video (or right-click it)'],
  [['B'], 'Add a bookmark line above the selected or focused video'],
  [['Ctrl+Z'], 'Undo the last change'],
  [['Ctrl+V'], 'Add copied YouTube links'],
  [['?'], 'Show these shortcuts'],
];

export const TRIAGE_SHORTCUTS: Shortcut[] = [
  [['K', 'Space'], 'Keep'],
  [['D', 'Backspace'], 'Remove (from Watch Later, or from the list)'],
  [['1–9'], 'Add to your lists 1–9'],
  [['L'], 'Add to a list…'],
  [['←'], 'Back'],
  [['O'], 'Open on YouTube'],
  [['Esc'], 'Exit triage'],
];
