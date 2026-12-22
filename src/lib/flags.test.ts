import { describe, expect, it } from 'vitest';
import { FLAG_DEFINITIONS } from './defaultData';
import { flagLabel, flagMatches } from './flags';

describe('flag labels', () => {
  it('every flag of the default database has a readable name', () => {
    for (const f of Object.keys(FLAG_DEFINITIONS)) expect(flagLabel(f), f).not.toBe(f);
  });

  it('shows user flags as typed and matches keys as well as names', () => {
    expect(flagLabel('my-flag')).toBe('my-flag');
    expect(flagLabel('constructor')).toBe('constructor');
    expect(flagMatches('reach-annex-xvii', 'annex xvii')).toBe(true);
    expect(flagMatches('reach-annex-xvii', 'reach-annex')).toBe(true);
    expect(flagMatches('flammable', 'svhc')).toBe(false);
  });
});
