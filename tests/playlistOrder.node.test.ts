import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  moveArrayItem,
  reorderIdsByVisibleSlice,
  resolveOrderedItemsByIds,
} from '../shared/playlistOrder.ts';

describe('Playlist order pure helpers', () => {
  it('moves items safely inside arrays without mutating original', () => {
    const src = ['a', 'b', 'c', 'd'];
    assert.deepEqual(moveArrayItem(src, 0, 2), ['b', 'c', 'a', 'd']);
    assert.deepEqual(moveArrayItem(src, 3, 1), ['a', 'd', 'b', 'c']);
    assert.deepEqual(moveArrayItem(src, 1, 1), ['a', 'b', 'c', 'd']);
    assert.deepEqual(moveArrayItem(src, -1, 2), ['a', 'b', 'c', 'd']);
    assert.deepEqual(src, ['a', 'b', 'c', 'd']);
  });

  it('reorders full ID lists via visible indices while keeping hidden IDs intact', () => {
    const full = ['a', 'missing-1', 'b', 'c', 'missing-2'];
    const visible = ['a', 'b', 'c'];

    // Moving down: a (0) -> after c (2)
    assert.deepEqual(
      reorderIdsByVisibleSlice(full, visible, 0, 2),
      ['missing-1', 'b', 'c', 'a', 'missing-2'],
    );

    // Moving up: c (2) -> before a (0)
    assert.deepEqual(
      reorderIdsByVisibleSlice(full, visible, 2, 0),
      ['c', 'a', 'missing-1', 'b', 'missing-2'],
    );

    // Out-of-bounds or missing ID is a safe noop
    assert.deepEqual(reorderIdsByVisibleSlice(full, visible, 0, 99), full);
  });

  it('orders items by preferred IDs and appends unranked items in original order', () => {
    const items = [{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }];
    assert.deepEqual(
      resolveOrderedItemsByIds(items, ['3', 'stale', '1', '3']).map((i) => i.id),
      ['3', '1', '2', '4'],
    );
    assert.deepEqual(
      resolveOrderedItemsByIds(items, []).map((i) => i.id),
      ['1', '2', '3', '4'],
    );
  });
});
