import { describe, expect, it } from 'vitest';
import { rewardPoints, selectTheme, walletFor } from './themeRewards';

describe('Study themes', () => {
  it('preserves awards when the first reading, chat or class is later deleted', () => {
    const wallet = walletFor({ sessions: [{ created_at: '2026-01-03' }], classes: [{ created_at: '2026-01-02' }] }, '2026-01-01');
    expect(walletFor({ themeRewards: wallet })).toEqual(wallet);
    expect(rewardPoints(wallet)).toEqual({ earned: 45, remaining: 45 });
  });
  it('charges once and requires enough available points for a new theme', () => {
    const earned = walletFor({ classes: [{ created_at: '2026-01-02' }] });
    const bought = selectTheme(earned, 'space');
    expect(rewardPoints(bought).remaining).toBe(10);
    expect(selectTheme(selectTheme(bought, 'classic'), 'space')).toEqual(bought);
    expect(() => selectTheme(bought, 'blossom')).toThrow('more points');
    expect(() => selectTheme(bought, 'missing')).toThrow('Choose a theme');
  });
  it('uses the original dates in existing workspaces and ignores an unknown selected theme', () => {
    const existing = walletFor({ sessions: [{ created_at: '2025-05' }, { created_at: '2025-01' }] });
    const wallet = walletFor({ themeRewards: { ...existing, owned: ['other'], active: 'other' } });
    expect(wallet.earned.first_chat).toBe('2025-01');
    expect(wallet.owned).toEqual([]);
    expect(wallet.active).toBe('classic');
  });
});
