import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { halloweenSeason, newYearOf, seasonOf } from '../src/renderer/season';

describe('seasonal look', () => {
  it('is Halloween from 25 October to 2 November', () => {
    assert.equal(halloweenSeason(new Date(2026, 9, 24, 23, 59)), false);
    assert.equal(halloweenSeason(new Date(2026, 9, 25, 0, 0)), true);
    assert.equal(halloweenSeason(new Date(2026, 9, 31)), true);
    assert.equal(halloweenSeason(new Date(2026, 10, 2, 23, 59)), true);
    assert.equal(halloweenSeason(new Date(2026, 10, 3)), false);
    assert.equal(halloweenSeason(new Date(2026, 5, 1)), false);
  });

  it('is white and red for Independence Day from 8 to 12 November, nothing between and after', () => {
    assert.equal(seasonOf(new Date(2026, 10, 7, 23, 59)), null);
    assert.equal(seasonOf(new Date(2026, 10, 8)), 'independence');
    assert.equal(seasonOf(new Date(2026, 10, 11, 12)), 'independence');
    assert.equal(seasonOf(new Date(2026, 10, 12, 23, 59)), 'independence');
    assert.equal(seasonOf(new Date(2026, 10, 13)), null);
    assert.equal(seasonOf(new Date(2026, 9, 31)), 'halloween');
  });

  it('is Christmas from Saint Nicholas\' Day to Boxing Day, then New Year\'s Eve across the new year', () => {
    assert.equal(seasonOf(new Date(2026, 11, 5, 23, 59)), null);
    assert.equal(seasonOf(new Date(2026, 11, 6)), 'christmas');
    assert.equal(seasonOf(new Date(2026, 11, 24, 18)), 'christmas');
    assert.equal(seasonOf(new Date(2026, 11, 26, 23, 59)), 'christmas');
    assert.equal(seasonOf(new Date(2026, 11, 27)), null);
    assert.equal(seasonOf(new Date(2026, 11, 29, 23, 59)), null);
    assert.equal(seasonOf(new Date(2026, 11, 30)), 'newyear');
    assert.equal(seasonOf(new Date(2026, 11, 31, 23, 59)), 'newyear');
    assert.equal(seasonOf(new Date(2027, 0, 1)), 'newyear');
    assert.equal(seasonOf(new Date(2027, 0, 2, 23, 59)), 'newyear');
    assert.equal(seasonOf(new Date(2027, 0, 3)), null);
  });

  it('shows the coming year on New Year\'s Eve and the new one from 1 January', () => {
    assert.equal(newYearOf(new Date(2026, 11, 30)), 2027);
    assert.equal(newYearOf(new Date(2026, 11, 31, 23, 59)), 2027);
    assert.equal(newYearOf(new Date(2027, 0, 1)), 2027);
    assert.equal(newYearOf(new Date(2027, 0, 2)), 2027);
  });
});
