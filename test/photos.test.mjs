import test from 'node:test';
import assert from 'node:assert/strict';
import { isPhotoShape } from '../js/photos.js';

test('keeps 3:2 room photos, drops logos, maps, portraits and floor plans', () => {
  assert.ok(isPhotoShape(1024, 683, 2));
  assert.ok(isPhotoShape(683, 1024, 2));
  assert.ok(isPhotoShape(1024, 682, 2));
  assert.ok(isPhotoShape(1066, 853, 2)); // a 5:4 cover photo
  assert.ok(isPhotoShape(1280, 853, 2));
  assert.ok(!isPhotoShape(853, 1066, 2)); // portrait 4:5
  assert.ok(!isPhotoShape(837, 419, 3)); // a wide logo
  assert.ok(!isPhotoShape(640, 640, 2)); // map snippet
  assert.ok(!isPhotoShape(880, 1179, 2)); // agent portrait (3:4)
  assert.ok(!isPhotoShape(2528, 1689, 2)); // team photo / floor plan at print size
  assert.ok(!isPhotoShape(202, 101, 2)); // logo
  assert.ok(!isPhotoShape(1024, 683, 1)); // 1-bit mask
});

test('tells floor plans and black-and-white portraits from photos', async () => {
  const { photoKind } = await import('../js/photos.js');
  assert.equal(photoKind({ sat: 40, white: 0.05 }), 'photo');
  assert.equal(photoKind({ sat: 3, white: 0.02 }), 'portrait');
  assert.equal(photoKind({ sat: 2, white: 0.8 }), 'plan');
  assert.equal(photoKind({ sat: 25, white: 0.6 }), 'plan');
});
