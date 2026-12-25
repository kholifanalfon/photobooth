import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPointerDistance,
  computePinchZoom,
  computePanOffsets
} from '../src/utils/cropGestureMath.js';

test('cropGestureMath - pinch zoom & pan calculations', async (t) => {
  await t.test('getPointerDistance computes Euclidean distance between two fingers', () => {
    const dist = getPointerDistance({ x: 0, y: 0 }, { x: 30, y: 40 });
    assert.strictEqual(dist, 50);
  });

  await t.test('computePinchZoom scales zoom proportionally and clamps within [1, 2.5]', () => {
    assert.strictEqual(computePinchZoom(1, 100, 150), 1.5);
    assert.strictEqual(computePinchZoom(1.5, 100, 300), 2.5);
    assert.strictEqual(computePinchZoom(1.2, 100, 40), 1);
  });

  await t.test('computePanOffsets updates offsets and clamps to [-1, 1]', () => {
    const res = computePanOffsets(0, 0, 28, -28, 56);
    assert.strictEqual(res.offsetX, -0.5);
    assert.strictEqual(res.offsetY, 0.5);

    const clamped = computePanOffsets(0.9, -0.9, -200, 200, 56);
    assert.strictEqual(clamped.offsetX, 1);
    assert.strictEqual(clamped.offsetY, -1);
  });
});
