import assert from 'node:assert/strict';
import test from 'node:test';
import { aadhaarMaskFromDrag, imageContentBounds } from '../../../shared/aadhaarMaskGeometry.mjs';

test('fits the image within its preview and maps gestures to image-relative coordinates', () => {
  const bounds = imageContentBounds({ width: 300, height: 260 }, { width: 1200, height: 800 });
  assert.deepEqual(bounds, { left: 0, top: 30, width: 300, height: 200 });
  assert.deepEqual(aadhaarMaskFromDrag({ x: 30, y: 50 }, { x: 150, y: 70 }, bounds), {
    x: 0.1, y: 0.1, width: 0.4, height: 0.1,
  });
});

test('clamps masks to the image and rejects tiny gestures and invalid dimensions', () => {
  const bounds = imageContentBounds({ width: 300, height: 260 }, { width: 1200, height: 800 });
  assert.deepEqual(aadhaarMaskFromDrag({ x: 280, y: 220 }, { x: 340, y: 270 }, bounds), {
    x: 0.9333333333333333, y: 0.95, width: 0.06666666666666667, height: 0.05,
  });
  assert.equal(aadhaarMaskFromDrag({ x: 20, y: 40 }, { x: 22, y: 41 }, bounds), null);
  assert.equal(imageContentBounds({ width: 0, height: 1 }, { width: 1, height: 1 }), null);
});
