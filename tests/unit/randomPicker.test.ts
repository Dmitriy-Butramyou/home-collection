import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSlotReelStrip,
  computeWheelTargetRotation,
  getItemDisplayTitle,
  getPickerMode,
  getWheelSliceColors,
  pickRandomIndex,
  truncateWheelLabel,
  WHEEL_MAX_ITEMS,
  WHEEL_PALETTE,
} from '../../src/lib/randomPicker';
import type { CollectionField, CollectionItem } from '../../src/types';

function makeTitleField(fieldKey = 'name'): CollectionField {
  return {
    fieldKey,
    label: 'Title',
    fieldType: 'text',
    options: [],
    isRequired: true,
    hiddenFromGuests: false,
    showOnCard: true,
    isFilterable: false,
    sortOrder: 0,
  };
}

function makeItem(data: Record<string, unknown>, id = 'item-1'): CollectionItem {
  return {
    id,
    collectionId: 'col-1',
    data,
    memberStatuses: [],
    createdBy: 'user-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('randomPicker', () => {
  it('exposes frozen WHEEL_MAX_ITEMS and 6-color WHEEL_PALETTE constants', () => {
    assert.equal(WHEEL_MAX_ITEMS, 16);
    assert.equal(WHEEL_PALETTE.length, 6);
    for (const swatch of WHEEL_PALETTE) {
      assert.match(swatch.bg, /^#[0-9a-f]{6}$/i);
      assert.match(swatch.text, /^#[0-9a-f]{6}$/i);
    }
  });

  it('selects wheel mode for <= 16 items and slot mode for > 16 items', () => {
    assert.equal(getPickerMode(-1), 'wheel');
    assert.equal(getPickerMode(0), 'wheel');
    assert.equal(getPickerMode(1), 'wheel');
    assert.equal(getPickerMode(16), 'wheel');
    assert.equal(getPickerMode(17), 'slot');
    assert.equal(getPickerMode(100), 'slot');
  });

  it('assigns non-adjacent and wrap-around-safe wheel slice colors', () => {
    assert.deepEqual(getWheelSliceColors(0), []);
    assert.deepEqual(getWheelSliceColors(-3), []);
    assert.deepEqual(getWheelSliceColors(Number.NaN), []);
    assert.deepEqual(getWheelSliceColors(Number.POSITIVE_INFINITY), []);
    assert.deepEqual(getWheelSliceColors(0.5), []);

    assert.deepEqual(getWheelSliceColors(1), [WHEEL_PALETTE[0]]);

    for (let count = 2; count <= 16; count += 1) {
      const colors = getWheelSliceColors(count);
      assert.equal(colors.length, count, `Expected ${count} colors`);
      for (let i = 1; i < count; i += 1) {
        assert.notEqual(
          colors[i].bg,
          colors[i - 1].bg,
          `Adjacent slices ${i - 1} and ${i} collided for count=${count}`
        );
      }
      assert.notEqual(
        colors[count - 1].bg,
        colors[0].bg,
        `Wrap-around slices ${count - 1} and 0 collided for count=${count}`
      );
    }

    // Explicitly verify wrap-around guard cases (7 and 13)
    const colors7 = getWheelSliceColors(7);
    assert.equal(colors7[6].bg, WHEEL_PALETTE[1].bg);
    const colors13 = getWheelSliceColors(13);
    assert.equal(colors13[12].bg, WHEEL_PALETTE[1].bg);
  });

  it('picks uniform random indices and handles deterministic/edge inputs', () => {
    assert.equal(pickRandomIndex(0), -1);
    assert.equal(pickRandomIndex(-5), -1);
    assert.equal(pickRandomIndex(Number.NaN), -1);
    assert.equal(pickRandomIndex(Number.POSITIVE_INFINITY), -1);
    assert.equal(pickRandomIndex(0.9), -1);

    assert.equal(pickRandomIndex(1), 0);

    // Deterministic injectable RNG
    assert.equal(pickRandomIndex(10, () => 0), 0);
    assert.equal(pickRandomIndex(10, () => 0.5), 5);
    assert.equal(pickRandomIndex(10, () => 0.999999), 9);

    // Out-of-range RNG clamping
    assert.equal(pickRandomIndex(10, () => -0.5), 0);
    assert.equal(pickRandomIndex(10, () => Number.NaN), 0);
    assert.equal(pickRandomIndex(10, () => 1), 9);
    assert.equal(pickRandomIndex(10, () => 1.5), 9);

    // Default crypto/random path stays strictly in bounds
    for (const count of [2, 7, 16, 100]) {
      for (let i = 0; i < 100; i += 1) {
        const idx = pickRandomIndex(count);
        assert.ok(
          Number.isInteger(idx) && idx >= 0 && idx < count,
          `Out-of-bounds index ${idx} for count=${count}`
        );
      }
    }
  });

  it('computes monotonically increasing and accurately aligned wheel rotations', () => {
    assert.equal(computeWheelTargetRotation(120, 0, 0), 120);
    assert.equal(computeWheelTargetRotation(120, 0, -4), 120);
    assert.equal(computeWheelTargetRotation(120, 0, Number.NaN), 120);

    // Consecutive spins strictly increase by at least spins * 360
    let rot = 0;
    for (let step = 0; step < 5; step += 1) {
      const next = computeWheelTargetRotation(rot, step % 6, 6, 5, 0.15);
      assert.ok(next >= rot + 5 * 360, `Expected ${next} >= ${rot + 5 * 360}`);
      assert.ok(next > rot);
      rot = next;
    }

    // Exhaustive pointer-landing & boundary-margin verification
    const sliceCounts = [1, 2, 3, 6, 7, 12, 16];
    const jitters = [-0.5, -0.3, 0, 0.3, 0.5];
    const startingRotations = [0, 137.5, 2450];

    for (const sliceCount of sliceCounts) {
      const sliceAngle = 360 / sliceCount;
      for (let winnerIndex = 0; winnerIndex < sliceCount; winnerIndex += 1) {
        for (const jitter of jitters) {
          for (const startRot of startingRotations) {
            const targetRot = computeWheelTargetRotation(startRot, winnerIndex, sliceCount, 6, jitter);
            assert.ok(targetRot >= startRot + 6 * 360);

            const localAngleAtPointer = (((360 - (targetRot % 360)) % 360) + 360) % 360;
            const landedIndex = Math.floor(localAngleAtPointer / sliceAngle) % sliceCount;
            assert.equal(
              landedIndex,
              winnerIndex,
              `sliceCount=${sliceCount}, winner=${winnerIndex}, jitter=${jitter}, start=${startRot}, localAngle=${localAngleAtPointer}`
            );

            const sliceStart = winnerIndex * sliceAngle;
            const sliceEnd = (winnerIndex + 1) * sliceAngle;
            const distFromStart = localAngleAtPointer - sliceStart;
            const distFromEnd = sliceEnd - localAngleAtPointer;
            assert.ok(
              distFromStart >= 0.19 * sliceAngle && distFromEnd >= 0.19 * sliceAngle,
              `Too close to boundary: sliceCount=${sliceCount}, winner=${winnerIndex}, jitter=${jitter}, distStart=${distFromStart}, distEnd=${distFromEnd}`
            );
          }
        }
      }
    }

    // Negative winnerIndex and extraSpins < 1 normalization
    const negRot = computeWheelTargetRotation(0, -1, 4, 0, 0);
    assert.ok(negRot >= 360);
    const negLocal = (((360 - (negRot % 360)) % 360) + 360) % 360;
    assert.equal(Math.floor(negLocal / 90) % 4, 3);
  });

  it('builds slot reel strips with exact winner placement and zero back-to-back duplicates', () => {
    // Empty pool
    assert.deepEqual(buildSlotReelStrip([], 0), { strip: [], winnerSlotIndex: -1 });

    // Single item
    const single = buildSlotReelStrip(['only'], 0);
    assert.equal(single.strip.length, 42);
    assert.equal(single.winnerSlotIndex, 36);
    assert.ok(single.strip.every((item) => item === 'only'));

    // Two items (alternating, zero back-to-back duplicates)
    for (const winnerIdx of [0, 1]) {
      const two = buildSlotReelStrip(['A', 'B'], winnerIdx);
      assert.equal(two.strip.length, 42);
      assert.equal(two.winnerSlotIndex, 36);
      assert.equal(two.strip[two.winnerSlotIndex], ['A', 'B'][winnerIdx]);
      for (let i = 1; i < two.strip.length; i += 1) {
        assert.notEqual(two.strip[i], two.strip[i - 1]);
      }
    }

    // Three or more items with deterministic and default RNG
    let seed = 0;
    const deterministicRng = () => {
      seed = (seed + 0.37) % 1;
      return seed;
    };

    for (const size of [3, 5, 25]) {
      const pool = Array.from({ length: size }, (_, i) => `item-${i}`);
      for (const winnerIdx of [0, Math.floor(size / 2), size - 1]) {
        const det = buildSlotReelStrip(pool, winnerIdx, { random: deterministicRng });
        assert.equal(det.strip.length, 42);
        assert.equal(det.winnerSlotIndex, 36);
        assert.equal(det.strip[36], pool[winnerIdx]);
        for (let i = 1; i < det.strip.length; i += 1) {
          assert.notEqual(
            det.strip[i],
            det.strip[i - 1],
            `Back-to-back duplicate at slot ${i} for size=${size}, winner=${winnerIdx}`
          );
        }

        const rand = buildSlotReelStrip(pool, winnerIdx);
        assert.equal(rand.strip.length, 42);
        assert.equal(rand.winnerSlotIndex, 36);
        assert.equal(rand.strip[36], pool[winnerIdx]);
        for (let i = 1; i < rand.strip.length; i += 1) {
          assert.notEqual(rand.strip[i], rand.strip[i - 1]);
        }
      }
    }

    // Custom totalSlots / targetIndex and clamping
    const custom = buildSlotReelStrip(['A', 'B', 'C', 'D'], 2, {
      totalSlots: 20,
      targetIndex: 15,
      random: () => 0,
    });
    assert.equal(custom.strip.length, 20);
    assert.equal(custom.winnerSlotIndex, 15);
    assert.equal(custom.strip[15], 'C');
    for (let i = 1; i < custom.strip.length; i += 1) {
      assert.notEqual(custom.strip[i], custom.strip[i - 1]);
    }

    const clamped = buildSlotReelStrip(['A', 'B', 'C'], -1, {
      totalSlots: 2,
      targetIndex: 99,
      random: () => 0.5,
    });
    assert.equal(clamped.strip.length, 5);
    assert.equal(clamped.winnerSlotIndex, 4);
    assert.equal(clamped.strip[4], 'C');
  });

  it('truncates wheel labels cleanly with whitespace trimming and ellipsis', () => {
    assert.equal(truncateWheelLabel(''), '');
    assert.equal(truncateWheelLabel('   '), '');
    assert.equal(truncateWheelLabel('  Dune  ', 18), 'Dune');
    assert.equal(truncateWheelLabel('123456789012345678', 18), '123456789012345678');

    const longEn = truncateWheelLabel('The Fellowship of the Ring', 18);
    assert.ok(longEn.length <= 18);
    assert.ok(longEn.endsWith('…'));
    assert.equal(longEn, 'The Fellowship of…');

    const trailingSpace = truncateWheelLabel('Lord of the Rings', 8);
    assert.equal(trailingSpace, 'Lord of…');

    assert.equal(truncateWheelLabel('Hello', 1), '…');

    const cyrillic = truncateWheelLabel('  Мастер и Маргарита  ', 12);
    assert.ok(cyrillic.length <= 12);
    assert.equal(cyrillic, 'Мастер и Ма…');
  });

  it('extracts trimmed item display title or falls back to Untitled Item', () => {
    const titleField = makeTitleField('name');

    assert.equal(getItemDisplayTitle(makeItem({ name: '  The Hobbit  ' }), titleField), 'The Hobbit');
    assert.equal(getItemDisplayTitle(makeItem({ name: 1984 }), titleField), '1984');
    assert.equal(getItemDisplayTitle(makeItem({ name: '   ' }), titleField), 'Untitled Item');
    assert.equal(getItemDisplayTitle(makeItem({ name: null }), titleField), 'Untitled Item');
    assert.equal(getItemDisplayTitle(makeItem({}), titleField), 'Untitled Item');
    assert.equal(getItemDisplayTitle(makeItem({ name: 'Valid' }), null), 'Untitled Item');
  });
});
