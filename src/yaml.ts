import { stringify } from 'yaml';

/** The same document as YAML. */
export function toYaml(value: unknown): string {
  return stringify(value, { lineWidth: 0, aliasDuplicateObjects: false });
}
