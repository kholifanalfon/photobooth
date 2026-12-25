import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PRINT_ROOT_ID,
  PRINTING_BODY_CLASS,
  expandPrintJobSheets,
  prepareBrowserPrintSheets,
  cleanupBrowserPrintRoot,
  printWithBrowserDialog
} from '../src/utils/browserPrint.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function createMockDom() {
  const elementsById = new Map();
  const windowListeners = new Map();

  function createElement(tagName) {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const el = {
      tagName: tagName.toUpperCase(),
      children: [],
      parentNode: null,
      _id: '',
      _src: '',
      complete: false,
      naturalWidth: 0,
      className: '',
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        contains: (name) => classes.has(name)
      },
      set id(val) {
        if (this._id) elementsById.delete(this._id);
        this._id = val;
        if (val) elementsById.set(val, this);
      },
      get id() {
        return this._id;
      },
      set src(val) {
        this._src = val;
        // Simulate asynchronous image load on next microtask
        queueMicrotask(() => {
          this.complete = true;
          this.naturalWidth = 1200;
          const handlers = listeners.get('load') || [];
          handlers.slice().forEach((fn) => fn());
        });
      },
      get src() {
        return this._src;
      },
      decode: async () => {},
      setAttribute: (k, v) => attrs.set(k, v),
      getAttribute: (k) => attrs.get(k),
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        if (child.id) elementsById.set(child.id, child);
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
        child.parentNode = null;
        if (child.id) elementsById.delete(child.id);
        return child;
      },
      addEventListener(evt, fn) {
        if (!listeners.has(evt)) listeners.set(evt, []);
        listeners.get(evt).push(fn);
      },
      removeEventListener(evt, fn) {
        const list = listeners.get(evt) || [];
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      }
    };
    return el;
  }

  const body = createElement('body');
  const doc = {
    body,
    createElement,
    getElementById: (id) => elementsById.get(id) || null
  };

  const win = {
    printCalled: false,
    eventsDuringPrint: [],
    addEventListener(evt, fn) {
      if (!windowListeners.has(evt)) windowListeners.set(evt, []);
      windowListeners.get(evt).push(fn);
    },
    dispatchEvent(evtName) {
      const list = windowListeners.get(evtName) || [];
      windowListeners.set(evtName, []);
      list.forEach((fn) => fn());
    },
    print() {
      win.printCalled = true;
      win.eventsDuringPrint.push({
        hasPrintingClass: body.classList.contains(PRINTING_BODY_CLASS),
        printRoot: doc.getElementById(PRINT_ROOT_ID)
      });
    }
  };

  return { doc, win, body };
}

test('browserPrint - expandPrintJobSheets expands copies cleanly', () => {
  const sheets = expandPrintJobSheets([
    { url: '/uploads/composite.jpg', copies: 2, label: 'Full Frame' },
    { url: '/uploads/pose1.jpg', copies: 1 },
    null,
    { copies: 3 }
  ]);

  assert.equal(sheets.length, 3);
  assert.equal(sheets[0].url, '/uploads/composite.jpg');
  assert.equal(sheets[1].url, '/uploads/composite.jpg');
  assert.equal(sheets[2].url, '/uploads/pose1.jpg');
});

test('browserPrint - mounts print root, closes loading modal before window.print, and cleans up on afterprint', async () => {
  const originalWindow = global.window;
  const originalDocument = global.document;
  const { doc, win, body } = createMockDom();
  global.window = win;
  global.document = doc;

  try {
    const timeline = [];
    const origPrint = win.print;
    win.print = () => {
      timeline.push('window.print');
      origPrint();
    };

    const result = await printWithBrowserDialog(
      [
        { url: 'http://localhost:5000/uploads/photo_1.jpg', copies: 2 },
        { url: 'http://localhost:5000/uploads/photo_2.jpg', copies: 1 }
      ],
      {
        dialogDelayMs: 0,
        onBeforeOpenDialog: () => {
          timeline.push('closeLoadingModal');
        }
      }
    );

    assert.equal(result, true);
    assert.deepEqual(timeline, ['closeLoadingModal', 'window.print']);
    assert.equal(win.printCalled, true);
    assert.equal(win.eventsDuringPrint[0].hasPrintingClass, true);

    const printRoot = win.eventsDuringPrint[0].printRoot;
    assert.ok(printRoot, 'Must mount #photobooth-print-root on document.body');
    assert.equal(printRoot.children.length, 3, 'Must render 3 print sheets for 2+1 copies');
    assert.equal(printRoot.children[0].className, 'photobooth-print-sheet');
    assert.equal(printRoot.children[0].children[0].className, 'photobooth-print-image');
    assert.equal(printRoot.children[0].children[0].src, 'http://localhost:5000/uploads/photo_1.jpg');
    assert.equal(printRoot.children[2].children[0].src, 'http://localhost:5000/uploads/photo_2.jpg');

    // Simulate browser afterprint event
    win.dispatchEvent('afterprint');
    assert.equal(doc.getElementById(PRINT_ROOT_ID), null, 'afterprint must remove #photobooth-print-root');
    assert.equal(body.classList.contains(PRINTING_BODY_CLASS), false, 'afterprint must remove body class');
  } finally {
    cleanupBrowserPrintRoot();
    if (originalWindow !== undefined) global.window = originalWindow;
    else delete global.window;
    if (originalDocument !== undefined) global.document = originalDocument;
    else delete global.document;
  }
});

test('browserPrint - aborts cleanly when cancelled before opening dialog', async () => {
  const originalWindow = global.window;
  const originalDocument = global.document;
  const { doc, win } = createMockDom();
  global.window = win;
  global.document = doc;

  try {
    let cancelled = false;
    const result = await printWithBrowserDialog(
      [{ url: 'data:image/jpeg;base64,abc', copies: 1 }],
      {
        dialogDelayMs: 0,
        isCancelled: () => cancelled,
        onBeforeOpenDialog: () => {
          cancelled = true;
        }
      }
    );

    assert.equal(result, false);
    assert.equal(win.printCalled, false);
    assert.equal(doc.getElementById(PRINT_ROOT_ID), null);
  } finally {
    cleanupBrowserPrintRoot();
    if (originalWindow !== undefined) global.window = originalWindow;
    else delete global.window;
    if (originalDocument !== undefined) global.document = originalDocument;
    else delete global.document;
  }
});

test('browserPrint - index.css isolates #photobooth-print-root during @media print', () => {
  const css = fs.readFileSync(path.join(projectRoot, 'src/index.css'), 'utf8');
  assert.ok(css.includes('#photobooth-print-root'), 'index.css must style #photobooth-print-root');
  assert.ok(
    css.includes('body.photobooth-printing > *:not(#photobooth-print-root)'),
    'index.css must hide all non-print UI elements during browser print'
  );
  assert.ok(
    css.includes('body.photobooth-printing #photobooth-print-root'),
    'index.css must show #photobooth-print-root during browser print'
  );
});

test('browserPrint - SessionManagerModal and PreviewResult integrate printWithBrowserDialog', () => {
  const sessionMgr = fs.readFileSync(path.join(projectRoot, 'src/components/SessionManagerModal.jsx'), 'utf8');
  const previewRes = fs.readFileSync(path.join(projectRoot, 'src/components/PreviewResult.jsx'), 'utf8');

  assert.ok(sessionMgr.includes('printWithBrowserDialog'), 'SessionManagerModal must use printWithBrowserDialog');
  assert.ok(sessionMgr.includes('onBeforeOpenDialog'), 'SessionManagerModal must close PrintProgressModal before window.print()');
  assert.ok(previewRes.includes('printWithBrowserDialog'), 'PreviewResult must use printWithBrowserDialog');
  assert.ok(previewRes.includes('onBeforeOpenDialog'), 'PreviewResult must close PrintProgressModal before window.print()');
});
