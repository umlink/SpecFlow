export const themePresets = [
  {
    name: 'neutral',
    label: 'Neutral',
    primary: 'oklch(0.205 0 0)',
    foreground: 'oklch(0.985 0 0)',
  },
  {
    name: 'stone',
    label: 'Stone',
    primary: 'oklch(0.216 0.006 56.043)',
    foreground: 'oklch(0.985 0.001 106.423)',
  },
  {
    name: 'zinc',
    label: 'Zinc',
    primary: 'oklch(0.21 0.006 285.885)',
    foreground: 'oklch(0.985 0 0)',
  },
  {
    name: 'mauve',
    label: 'Mauve',
    primary: 'oklch(0.212 0.019 322.12)',
    foreground: 'oklch(0.985 0 0)',
  },
  {
    name: 'olive',
    label: 'Olive',
    primary: 'oklch(0.228 0.013 107.4)',
    foreground: 'oklch(0.988 0.003 106.5)',
  },
  {
    name: 'mist',
    label: 'Mist',
    primary: 'oklch(0.218 0.008 223.9)',
    foreground: 'oklch(0.987 0.002 197.1)',
  },
  {
    name: 'taupe',
    label: 'Taupe',
    primary: 'oklch(0.214 0.009 43.1)',
    foreground: 'oklch(0.986 0.002 67.8)',
  },
  {
    name: 'amber',
    label: 'Amber',
    primary: 'oklch(0.555 0.163 48.998)',
    foreground: 'oklch(0.987 0.022 95.277)',
  },
  {
    name: 'blue',
    label: 'Blue',
    primary: 'oklch(0.488 0.243 264.376)',
    foreground: 'oklch(0.97 0.014 254.604)',
  },
  {
    name: 'cyan',
    label: 'Cyan',
    primary: 'oklch(0.52 0.105 223.128)',
    foreground: 'oklch(0.984 0.019 200.873)',
  },
  {
    name: 'emerald',
    label: 'Emerald',
    primary: 'oklch(0.508 0.118 165.612)',
    foreground: 'oklch(0.979 0.021 166.113)',
  },
  {
    name: 'fuchsia',
    label: 'Fuchsia',
    primary: 'oklch(0.518 0.253 323.949)',
    foreground: 'oklch(0.977 0.017 320.058)',
  },
  {
    name: 'green',
    label: 'Green',
    primary: 'oklch(0.527 0.154 150.069)',
    foreground: 'oklch(0.982 0.018 155.826)',
  },
  {
    name: 'indigo',
    label: 'Indigo',
    primary: 'oklch(0.457 0.24 277.023)',
    foreground: 'oklch(0.962 0.018 272.314)',
  },
  {
    name: 'lime',
    label: 'Lime',
    primary: 'oklch(0.841 0.238 128.85)',
    foreground: 'oklch(0.405 0.101 131.063)',
  },
  {
    name: 'orange',
    label: 'Orange',
    primary: 'oklch(0.553 0.195 38.402)',
    foreground: 'oklch(0.98 0.016 73.684)',
  },
  {
    name: 'pink',
    label: 'Pink',
    primary: 'oklch(0.525 0.223 3.958)',
    foreground: 'oklch(0.971 0.014 343.198)',
  },
  {
    name: 'purple',
    label: 'Purple',
    primary: 'oklch(0.496 0.265 301.924)',
    foreground: 'oklch(0.977 0.014 308.299)',
  },
  {
    name: 'red',
    label: 'Red',
    primary: 'oklch(0.505 0.213 27.518)',
    foreground: 'oklch(0.971 0.013 17.38)',
  },
  {
    name: 'rose',
    label: 'Rose',
    primary: 'oklch(0.514 0.222 16.935)',
    foreground: 'oklch(0.969 0.015 12.422)',
  },
  {
    name: 'sky',
    label: 'Sky',
    primary: 'oklch(0.5 0.134 242.749)',
    foreground: 'oklch(0.977 0.013 236.62)',
  },
  {
    name: 'teal',
    label: 'Teal',
    primary: 'oklch(0.511 0.096 186.391)',
    foreground: 'oklch(0.984 0.014 180.72)',
  },
  {
    name: 'violet',
    label: 'Violet',
    primary: 'oklch(0.491 0.27 292.581)',
    foreground: 'oklch(0.969 0.016 293.756)',
  },
  {
    name: 'yellow',
    label: 'Yellow',
    primary: 'oklch(0.852 0.199 91.936)',
    foreground: 'oklch(0.421 0.095 57.708)',
  },
] as const;

export type ThemeName = (typeof themePresets)[number]['name'];
export const DEFAULT_THEME: ThemeName = 'neutral';
export const THEME_STORAGE_KEY = 'aiflow.appearance.theme';

/** Border depth presets; the values themselves live in globals.css per light/dark mode. */
export const borderDepthPresets = [
  { name: 'subtle', label: '较浅' },
  { name: 'default', label: '标准' },
  { name: 'strong', label: '较深' },
] as const;
export type BorderDepth = (typeof borderDepthPresets)[number]['name'];
export const DEFAULT_BORDER_DEPTH: BorderDepth = 'default';
export const BORDER_STORAGE_KEY = 'aiflow.appearance.border';

export function isBorderDepth(value: unknown): value is BorderDepth {
  return borderDepthPresets.some((preset) => preset.name === value);
}

export function readBorderDepth(): BorderDepth {
  try {
    const stored: unknown = localStorage.getItem(BORDER_STORAGE_KEY);
    return isBorderDepth(stored) ? stored : DEFAULT_BORDER_DEPTH;
  } catch {
    return DEFAULT_BORDER_DEPTH;
  }
}

export function applyBorderDepth(depth: BorderDepth): void {
  if (depth === DEFAULT_BORDER_DEPTH) delete document.documentElement.dataset.border;
  else document.documentElement.dataset.border = depth;
}

export function saveBorderDepth(depth: string): boolean {
  if (!isBorderDepth(depth)) return false;
  try {
    localStorage.setItem(BORDER_STORAGE_KEY, depth);
    return true;
  } catch {
    return false;
  }
}

export function isThemeName(value: unknown): value is ThemeName {
  return themePresets.some((preset) => preset.name === value);
}

export function themeTokens(name: string): Record<string, string> {
  const preset = themePresets.find((item) => item.name === name) ?? themePresets[0];
  const emphasis =
    preset.name === 'yellow' || preset.name === 'lime' ? preset.foreground : preset.primary;
  const hoverTarget = preset.name === 'yellow' || preset.name === 'lime' ? 'white' : 'black';
  return {
    '--primary': preset.primary,
    '--primary-foreground': preset.foreground,
    '--primary-hover': `color-mix(in oklch, ${preset.primary}, ${hoverTarget} 8%)`,
    '--theme-emphasis': emphasis,
    '--theme-soft': `color-mix(in oklch, ${preset.primary} 6%, white)`,
    '--ring': emphasis,
    '--sidebar-primary': preset.primary,
    '--sidebar-primary-foreground': preset.foreground,
    '--sidebar-ring': emphasis,
  };
}

export function readTheme(): ThemeName {
  try {
    const stored: unknown = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeName(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function applyTheme(name: ThemeName): void {
  for (const [token, value] of Object.entries(themeTokens(name))) {
    document.documentElement.style.setProperty(token, value);
  }
  document.documentElement.dataset.theme = name;
}

export function saveTheme(name: string): boolean {
  if (!isThemeName(name)) return false;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, name);
    return true;
  } catch {
    return false;
  }
}
