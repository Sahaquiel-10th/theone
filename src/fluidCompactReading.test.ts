import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('./fluid-workspace.css', import.meta.url),'utf8');
const scenes = readFileSync(new URL('./fluid-scenes.css', import.meta.url),'utf8');

test('compact task headings take up real space above the scrolling body and leave room for stop controls', () => {
  const compact = css.split('[data-fluid-desktop="false"] :is(.fluid-activity-panel,.fluid-local-panel) {')[1]?.split('}')[0];
  assert.match(compact, /flex:\s*none/);
  assert.match(compact, /overflow:\s*hidden/);
  const heading = css.split('[data-fluid-desktop="false"] :is(.fluid-activity-panel,.fluid-local-panel) > .fluid-panel-heading {')[1]?.split('}')[0];
  assert.match(heading, /position:\s*static/);
  assert.match(heading, /min-height:\s*40px/);
  assert.match(css, /\[data-task-progress-anchor\] \{[^}]*max-width:\s*100%/);
  assert.match(css, /\.task-transfer-row :is\(strong, small,[^}]*-webkit-line-clamp:\s*unset/);
});

test('phone Skills and task details can use the whole pane without unmounting their lists', () => {
  const phone = css.split('@media (max-width: 720px) {')[1]?.split('@media')[0];
  assert.match(phone,/\.things-task-split, \.feature-workflow-split/);
  assert.match(phone,/\[data-split-open="true"\].*\.fluid-split-primary \{ display: none/);
  assert.match(phone,/\.fluid-split-secondary\) \{[^}]*width: calc\(100% - 4px\)/);
});

function luminance(block: string, token: string) {
  const hex = block.match(new RegExp('--fluid-' + token + ':\\s*#([\\da-f]{6});','i'))?.[1];
  assert.ok(hex, token + ' should be opaque');
  return [0.2126,0.7152,0.0722].reduce((sum, weight, i) => {
    const c = parseInt(hex.slice(i * 2, i * 2 + 2), 16) / 255;
    return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  }, 0);
}

test('compact chat replaces the hidden skin with a readable surface for the entire assistant', () => {
  const compact = css.split('[data-fluid-desktop="false"] .fluid-canvas > .studio-assistant {')[1]?.split('}')[0];
  assert.ok(compact);
  assert.match(compact, /background:\s*var\(--fluid-material\) linear-gradient\(var\(--fluid-surface-top\), var\(--fluid-material\)\)/);
  for (const scene of ['[data-fluid-scene="graphite"]', '[data-fluid-scene="silver"]', '.execution-shell[data-fluid-material="optical"][data-fluid-scene]']) {
    const colors = scenes.split(scene + ' {')[1]?.split('}')[0];
    assert.ok(colors, scene);
    for (const text of ['ink','muted']) for (const surface of ['material','surface-top']) {
      const a = luminance(colors,text), b = luminance(colors,surface);
      const ratio = (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
      assert.ok(ratio >= 4.5, scene + ' ' + text + ' on ' + surface + ' contrast ' + ratio);
    }
  }
});

test('failed-turn status and restore actions stay legible on the user bubble', () => {
  const conversation = readFileSync(new URL('./fluid-conversation.css', import.meta.url),'utf8');
  const recovery = conversation.split('.coordinator-message.user > :is(.coordinator-feature-label, button.coordinator-task-link) {')[1]?.split('}')[0];
  assert.match(recovery, /color:\s*var\(--fluid-user-ink,/);
  const graphite = scenes.split('[data-fluid-scene="graphite"] {')[1].split('}')[0];
  assert.ok((luminance(graphite,'user-ink')+0.05)/(luminance(graphite,'user-fill')+0.05) >= 4.5);
});
