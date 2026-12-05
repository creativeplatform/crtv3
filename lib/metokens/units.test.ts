import { expect, it } from 'vitest';
import { meTokenSupplyToHuman, toFiniteNumber } from './units';

it('normalizes both wei strings and legacy fractional supplies', () => {
  expect(meTokenSupplyToHuman('8157198948020651867')).toBeCloseTo(8.157198948);
  expect(meTokenSupplyToHuman('8.157')).toBeCloseTo(8.157);
  expect(meTokenSupplyToHuman('1')).toBe(1e-18);
});

it('preserves fractional trades and rejects non-finite inputs', () => {
  expect(toFiniteNumber('0.069026')).toBe(0.069026);
  expect(toFiniteNumber('Infinity')).toBe(0);
  expect(toFiniteNumber('bad')).toBe(0);
});
