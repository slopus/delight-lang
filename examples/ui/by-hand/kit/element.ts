// The element tree a platform draws. Views say roles and tokens, never pixels.

export type Tone = 'accent' | 'danger' | 'muted';

export interface Props {
  /** The accessible name; also the text of a button, a tab or a field. */
  label?: string;
  icon?: string;
  tone?: Tone;
  layout?: string;
  value?: unknown;
  options?: { value: unknown; label: string }[];
  unit?: string;
  error?: string;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  onChange?: (value: any) => void;
}

export interface Element {
  type: string;
  props: Props;
  children: (Element | string)[];
}

export function h(type: string, props: Props = {}, ...children: (Element | string | null | (Element | null)[])[]): Element {
  return { type, props, children: children.flat().filter((child) => child !== null) };
}
