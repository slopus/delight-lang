export const theme = {
  light: { accent: '#A63C12', danger: '#B3261E', text: '#231A16', muted: '#6B5A52', surface: '#FFF8F5' },
  dark: { accent: '#FFB59A', danger: '#F2B8B5', text: '#F1DFD8', muted: '#BFA9A0', surface: '#1A110E' },
  spacing: 8,
  corner: 12,
};

export type Device = 'phone' | 'desktop';

export const LAYOUT = {
  phone: { tabs: 'bar', page: 'push', form: 'sheet', cards: 'column' },
  desktop: { tabs: 'sidebar', page: 'beside', form: 'dialog', cards: 'grid' },
} as const;
