import { describe, expect, test } from 'vitest';

import { getClosestGasEstimate } from './utils';

const succeedsFrom = (needed: number) => {
  const tried: number[] = [];
  const estimationFn = async (gas: number) => {
    tried.push(gas);
    return gas >= needed;
  };
  return { estimationFn, tried };
};

describe('getClosestGasEstimate', () => {
  test.each([
    [150_000, '200000'],
    [380_000, '400000'],
    [1_000_000, '1000000'],
    [1_357_384, '1400000'],
    [1_500_000, '1500000'],
  ])(
    'settles on the smallest 50k step at or above a swap that needs %i gas',
    async (needed, expected) => {
      expect(
        await getClosestGasEstimate(succeedsFrom(needed).estimationFn),
      ).toBe(expected);
    },
  );

  test('gives up without trying above 1.5M when the swap needs more', async () => {
    const { estimationFn, tried } = succeedsFrom(1_617_623);

    expect(await getClosestGasEstimate(estimationFn)).toBe('-1');
    expect(Math.max(...tried)).toBe(1_500_000);
  });
});
