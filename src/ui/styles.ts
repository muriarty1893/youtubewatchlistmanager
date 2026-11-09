// All UI styles, injected as one <style> element inside the shadow root.

export const CSS = `
:host, .wlm-app { all: initial; }
.wlm-app { position: absolute; inset: 0; display: flex; flex-direction: column; background: #0f0f0f; color: #f1f1f1;
  font: 14px/1.4 Roboto, Arial, sans-serif; outline: none; }
.wlm-app *, .wlm-app *::before, .wlm-app *::after { box-sizing: border-box; }
.wlm-app button { font: inherit; color: inherit; background: #272727; border: 0; border-radius: 18px; padding: 6px 14px; cursor: pointer; }
.wlm-app button:hover { background: #3a3a3a; }
.wlm-app button:disabled { opacity: .4; cursor: default; }
.wlm-app button.primary { background: #f1f1f1; color: #0f0f0f; font-weight: 500; }
.wlm-app button.danger { background: #cc0000; color: #fff; font-weight: 500; }
.wlm-app input, .wlm-app select { font: inherit; color: inherit; background: #121212; border: 1px solid #303030; border-radius: 8px; padding: 6px 10px; }
.wlm-app a { color: inherit; text-decoration: none; }
.wlm-app a:hover { text-decoration: underline; }

.top { display: flex; align-items: center; gap: 12px; padding: 12px 20px; border-bottom: 1px solid #272727; flex-wrap: wrap; }
.top h1 { font-size: 18px; margin: 0 8px 0 0; font-weight: 500; }
.top .count { color: #aaa; }
.top .sync { color: #aaa; font-size: 13px; }
.top .sync.error { color: #ff8a80; }
.top .warn { color: #ffb74d; font-size: 13px; }
.top .spacer { flex: 1; }
.badge { display: inline-block; min-width: 18px; padding: 0 6px; margin-left: 6px; border-radius: 9px; background: #cc0000; color: #fff; font-size: 12px; text-align: center; }

.filters { display: flex; align-items: center; gap: 8px; padding: 10px 20px; border-bottom: 1px solid #272727; flex-wrap: wrap; }
.filters input[type=search] { width: 280px; }
.filters input[type=number] { width: 90px; }
.filters .matching { color: #aaa; }
.filters label { display: flex; align-items: center; gap: 6px; color: #ccc; }
.popover { position: absolute; z-index: 10; background: #212121; border: 1px solid #303030; border-radius: 12px; padding: 8px; width: 320px; max-height: 420px; overflow: auto; overscroll-behavior: contain; box-shadow: 0 8px 24px rgba(0,0,0,.5); }
.popover .opt { display: flex; gap: 8px; align-items: center; padding: 4px 6px; border-radius: 6px; cursor: pointer; }
.popover .opt:hover { background: #303030; }
.popover .opt .n { margin-left: auto; color: #aaa; }

.banner { display: flex; align-items: center; gap: 12px; padding: 8px 20px; background: #1f2a1f; color: #c8e6c9; }
.banner.error { background: #3a1f1f; color: #ffcdd2; }
.banner.warn { background: #3a311f; color: #ffe0b2; }
.banner .spacer { flex: 1; }

.list { flex: 1; overflow: auto; overscroll-behavior: contain; position: relative; user-select: none; }
.row { position: absolute; left: 0; right: 0; height: 72px; display: flex; align-items: center; gap: 12px; padding: 4px 20px; border-bottom: 1px solid #1c1c1c; }
.row:hover { background: #181818; }
.row.selected { background: #263850; }
.row.focused { box-shadow: inset 3px 0 0 #3ea6ff; }
.row.pending { opacity: .45; }
.row.drop-before { box-shadow: inset 0 3px 0 #3ea6ff; }
.row input[type=checkbox] { width: 18px; height: 18px; accent-color: #3ea6ff; }
.row .pos { width: 48px; color: #888; font-size: 12px; text-align: right; }
.row .thumb { position: relative; width: 120px; height: 68px; border-radius: 6px; overflow: hidden; background: #222; flex: none; }
.row .thumb img { width: 100%; height: 100%; object-fit: cover; }
.row .thumb .dur { position: absolute; right: 4px; bottom: 4px; background: rgba(0,0,0,.8); padding: 0 4px; border-radius: 3px; font-size: 12px; }
.row .thumb .progress { position: absolute; left: 0; bottom: 0; height: 3px; background: #f00; }
.row .meta { min-width: 0; flex: 1; }
.row .title { display: block; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row .sub { color: #aaa; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.chip { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: 4px; font-size: 11px; vertical-align: middle; }
.chip.unavailable { background: #4a2a2a; color: #ffab91; }
.chip.new { background: #1b3a5c; color: #90caf9; }
.chip.removing { background: #333; color: #ccc; }
.handle { cursor: grab; color: #777; padding: 0 4px; font-size: 18px; }

.selbar { display: flex; align-items: center; gap: 10px; padding: 10px 20px; border-top: 1px solid #272727; background: #181818; }

.overlay { position: absolute; inset: 0; z-index: 20; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.6); }
.dialog { background: #212121; border-radius: 12px; padding: 20px 24px; min-width: 360px; max-width: 560px; }
.dialog h2 { margin: 0 0 8px; font-size: 18px; font-weight: 500; }
.dialog p { color: #ccc; margin: 8px 0 16px; }
.dialog .actions { display: flex; justify-content: flex-end; gap: 8px; }
.drop { border: 2px dashed #3ea6ff; border-radius: 16px; padding: 48px 64px; font-size: 20px; background: rgba(15,15,15,.9); }

.side { position: absolute; top: 0; right: 0; bottom: 0; width: 440px; z-index: 15; background: #181818; border-left: 1px solid #303030; overflow: auto; overscroll-behavior: contain; padding: 16px; }
.side .muted { color: #999; font-size: 12px; }
.side h2 { font-size: 16px; margin: 16px 0 8px; font-weight: 500; }
.side .item { padding: 8px 0; border-bottom: 1px solid #272727; display: flex; flex-direction: column; gap: 4px; }
.side .item .line { display: flex; gap: 8px; align-items: center; }
.side .item .muted { color: #999; font-size: 12px; }
.side .item .err { color: #ff8a80; font-size: 12px; }

.triage { position: absolute; inset: 0; z-index: 25; background: #0f0f0f; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; padding: 24px; }
.triage img { width: min(640px, 80vw); aspect-ratio: 16/9; object-fit: cover; border-radius: 12px; background: #222; }
.triage .title { font-size: 20px; font-weight: 500; max-width: 720px; text-align: center; }
.triage .sub { color: #aaa; }
.triage .keys { color: #888; font-size: 13px; }
.triage .counter { position: absolute; top: 16px; left: 24px; color: #aaa; }

.toast { position: absolute; left: 50%; bottom: 72px; transform: translateX(-50%); z-index: 30; background: #f1f1f1; color: #0f0f0f; padding: 10px 16px; border-radius: 8px; max-width: 80%; }
`;
