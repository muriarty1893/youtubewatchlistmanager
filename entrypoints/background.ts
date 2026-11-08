import { browser } from 'wxt/browser';
import { openOrFocusManager, registerManagerTabListeners } from '../src/background/managerTab';

export default defineBackground(() => {
  registerManagerTabListeners();
  browser.action.onClicked.addListener(() => {
    void openOrFocusManager();
  });
});
