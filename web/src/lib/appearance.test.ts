import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyBorderDepth,
  applyTheme,
  DEFAULT_BORDER_DEPTH,
  DEFAULT_THEME,
  isBorderDepth,
  isThemeName,
  readBorderDepth,
  readTheme,
  saveBorderDepth,
  saveTheme,
  THEME_STORAGE_KEY,
  themePresets,
  themeTokens,
} from './appearance';

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  document.documentElement.removeAttribute('style');
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.border;
});

describe('official theme preferences', () => {
  it('defaults to black Neutral and ignores the earlier custom color preference', () => {
    localStorage.setItem('aiflow.appearance.color', '#6366f1');
    expect(readTheme()).toBe('neutral');
    expect(themeTokens(DEFAULT_THEME)['--primary']).toBe('oklch(0.205 0 0)');
  });

  it('uses the official primary and foreground pair for all 24 presets', () => {
    expect(themePresets).toHaveLength(24);
    for (const preset of themePresets) {
      expect(themeTokens(preset.name)['--primary']).toBe(preset.primary);
      expect(themeTokens(preset.name)['--primary-foreground']).toBe(preset.foreground);
    }
    expect(themeTokens('yellow')['--theme-emphasis']).toBe('oklch(0.421 0.095 57.708)');
    expect(themeTokens('amber')['--primary-hover']).toContain('black 8%');
    expect(themeTokens('yellow')['--primary-hover']).toContain('white 8%');
  });

  it('persists valid names and rejects unknown values without overwriting the selection', () => {
    expect(saveTheme('blue')).toBe(true);
    expect(readTheme()).toBe('blue');
    expect(saveTheme('#0ea5e9')).toBe(false);
    expect(readTheme()).toBe('blue');
    localStorage.setItem(THEME_STORAGE_KEY, 'unknown');
    expect(readTheme()).toBe(DEFAULT_THEME);
    expect(isThemeName(null)).toBe(false);
    expect(themeTokens('unknown')).toEqual(themeTokens(DEFAULT_THEME));
  });

  it('falls back when storage is unavailable and reports unsaved appearance', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readTheme()).toBe(DEFAULT_THEME);
    applyTheme('blue');
    expect(saveTheme('blue')).toBe(false);
    expect(document.documentElement.dataset.theme).toBe('blue');
  });

  it('changes interaction tokens without overwriting business semantic colors', () => {
    applyTheme('rose');
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe(
      themeTokens('rose')['--primary'],
    );
    expect(document.documentElement.style.getPropertyValue('--status-done')).toBe('');
    expect(document.documentElement.dataset.theme).toBe('rose');
  });
});

describe('border depth preference', () => {
  it('defaults to the standard depth and keeps the attribute unset for CSS defaults', () => {
    expect(readBorderDepth()).toBe(DEFAULT_BORDER_DEPTH);
    applyBorderDepth(DEFAULT_BORDER_DEPTH);
    expect(document.documentElement.dataset.border).toBeUndefined();
  });

  it('persists valid depths and reflects non-default depths on the document', () => {
    expect(saveBorderDepth('strong')).toBe(true);
    expect(readBorderDepth()).toBe('strong');
    applyBorderDepth('strong');
    expect(document.documentElement.dataset.border).toBe('strong');
    applyBorderDepth('subtle');
    expect(document.documentElement.dataset.border).toBe('subtle');
  });

  it('rejects unknown depths without overwriting the selection', () => {
    saveBorderDepth('strong');
    expect(saveBorderDepth('black')).toBe(false);
    expect(readBorderDepth()).toBe('strong');
    expect(isBorderDepth('gray-300')).toBe(false);
    localStorage.setItem('aiflow.appearance.border', 'unknown');
    expect(readBorderDepth()).toBe(DEFAULT_BORDER_DEPTH);
  });
});
