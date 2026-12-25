import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getLockedFrameStorageKey,
  saveDeviceFrame,
  loadDeviceFrame,
  clearDeviceFrame
} from '../src/utils/deviceFrameMemory.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  };
}

test('deviceFrameMemory - save, load, and invalidate per event', async (t) => {
  await t.test('saves and loads custom frame matching active event frames', () => {
    const storage = createMemoryStorage();
    const frameA = { id: 'frame_a', enabled: true, photoCount: 3, slots: [{ x: 0, y: 0, width: 100, height: 100 }] };

    const saved = saveDeviceFrame('event_1', {
      layoutType: 'CUSTOM_4R',
      customFrame: frameA,
      photoCount: 3,
      frameColor: '#FFFFFF'
    }, storage);

    assert.strictEqual(saved, true);
    const loaded = loadDeviceFrame('event_1', [frameA], storage);
    assert.ok(loaded);
    assert.strictEqual(loaded.customFrame.id, 'frame_a');
    assert.strictEqual(loaded.photoCount, 3);

    // Different event does not inherit event_1's frame
    assert.strictEqual(loadDeviceFrame('event_2', [frameA], storage), null);
  });

  await t.test('returns null and clears storage when saved custom frame no longer exists', () => {
    const storage = createMemoryStorage();
    const frameA = { id: 'frame_a', enabled: true, slots: [{ x: 0, y: 0, width: 100, height: 100 }] };
    saveDeviceFrame('event_1', { layoutType: 'CUSTOM_4R', customFrame: frameA }, storage);

    const loaded = loadDeviceFrame('event_1', [], storage);
    assert.strictEqual(loaded, null);
    assert.strictEqual(storage.getItem(getLockedFrameStorageKey('event_1')), null);
  });

  await t.test('supports built-in layout fallback when no custom frames exist', () => {
    const storage = createMemoryStorage();
    saveDeviceFrame('default', { layoutType: 'STRIP_4', frameColor: '#000000' }, storage);

    const loaded = loadDeviceFrame('default', [], storage);
    assert.strictEqual(loaded.layoutType, 'STRIP_4');
    assert.strictEqual(loaded.frameColor, '#000000');

    clearDeviceFrame('default', storage);
    assert.strictEqual(loadDeviceFrame('default', [], storage), null);
  });
});
