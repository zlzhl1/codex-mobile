import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../client/viewport.js', import.meta.url), 'utf8');
function setup({ withVisual = true } = {}) {
  const listeners = new Map(), styles = new Map(), classes = new Set();
  const listen = name => (type, callback) => listeners.set(name + ':' + type, callback);
  const root = { clientHeight: 800, style: { setProperty: (key, value) => styles.set(key, value) }, classList: { toggle: (name, on) => on ? classes.add(name) : classes.delete(name) } };
  const messages = { scrollHeight: 2000, scrollTop: 1400, clientHeight: 600 };
  const frames = [];
  const window = {
    innerHeight: 800, scrollX: 0, scrollY: 0,
    visualViewport: withVisual ? { height: 800, offsetTop: 0, scale: 1, addEventListener: listen('visual') } : undefined,
    addEventListener: listen('window'),
    requestAnimationFrame: callback => { frames.push(callback); return frames.length; },
    scrollTo: (x, y) => { window.scrollX = x; window.scrollY = y; }
  };
  const document = { documentElement: root, getElementById: () => messages, addEventListener: listen('document') };
  const context = vm.createContext({ window, document });
  vm.runInContext(source, context);
  context.CodexViewport.install();
  return { window, root, messages, styles, classes, frames,
    event(name) { assert.ok(listeners.has(name), name); listeners.get(name)(); },
    flush() { const callbacks = frames.splice(0); callbacks.forEach(callback => callback()); } };
}

test('keyboard resize and Safari focus pan keep the shell inside the visible rectangle', () => {
  const app = setup();
  app.window.visualViewport.height = 400;
  app.window.visualViewport.offsetTop = 140;
  app.window.scrollY = 320;
  app.event('visual:resize');
  app.event('visual:scroll');
  assert.equal(app.frames.length, 1, 'keyboard events coalesce into one update');
  app.flush();
  assert.equal(app.styles.get('--app-height'), '400px');
  assert.equal(app.styles.get('--app-top'), '140px');
  assert.equal(app.classes.has('keyboard-open'), true);
  assert.equal(app.window.scrollY, 0, 'focus scrolling must not push the app off screen');
  assert.equal(app.messages.scrollTop, 2000, 'latest messages follow the bottom');
  app.window.visualViewport.offsetTop = 190;
  app.event('visual:scroll');
  app.flush();
  assert.equal(app.styles.get('--app-top'), '190px', 'panning without resizing also updates position');
});

test('dismissing the keyboard clears its offset even when Safari retains stale geometry', () => {
  const app = setup();
  app.window.visualViewport.height = 400;
  app.window.visualViewport.offsetTop = 120;
  app.event('visual:resize'); app.flush();
  app.window.visualViewport.height = 800;
  app.event('visual:resize'); app.flush();
  assert.equal(app.styles.get('--app-height'), '800px');
  assert.equal(app.styles.get('--app-top'), '0px');
  assert.equal(app.classes.has('keyboard-open'), false);
});

test('reading older messages retains the scroll position across keyboard and orientation changes', () => {
  const app = setup();
  app.messages.scrollTop = 300;
  app.window.visualViewport.height = 400;
  app.event('document:focusin'); app.flush();
  assert.equal(app.messages.scrollTop, 300);
  app.window.innerHeight = app.root.clientHeight = 390;
  app.window.visualViewport.height = 220;
  app.event('window:orientationchange'); app.flush();
  assert.equal(app.styles.get('--app-height'), '220px');
  assert.equal(app.messages.scrollTop, 300);
});

test('pinch zoom keeps native magnification and panning without forced scroll resets', () => {
  const app = setup();
  app.window.visualViewport.scale = 2;
  app.window.visualViewport.height = 400;
  app.window.visualViewport.offsetTop = 120;
  app.window.scrollY = 100;
  app.event('visual:resize'); app.flush();
  assert.equal(app.styles.get('--app-height'), '800px');
  assert.equal(app.styles.get('--app-top'), '0px');
  assert.equal(app.window.scrollY, 100);
});

test('browsers without VisualViewport use the window size and still prevent root scrolling', () => {
  const app = setup({ withVisual: false });
  app.window.innerHeight = app.root.clientHeight = 500;
  app.window.scrollY = 100;
  app.event('window:resize'); app.event('window:scroll'); app.flush();
  assert.equal(app.styles.get('--app-height'), '500px');
  assert.equal(app.styles.get('--app-top'), '0px');
  assert.equal(app.window.scrollY, 0);
});
