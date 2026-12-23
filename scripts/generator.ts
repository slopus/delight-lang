// Builds src/generator.wasm from generator/. Only needed after changing it or
// the tree-sitter version; takes Rust with the wasm32-unknown-unknown target.

import { spawnSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const target = 'wasm32-unknown-unknown';
// Paths of this computer stay out of the file.
const flags = [
  '-Clink-arg=-zstack-size=8388608',
  `--remap-path-prefix=${root}=.`,
  `--remap-path-prefix=${process.env['CARGO_HOME'] ?? join(process.env['HOME'] ?? '', '.cargo')}=cargo`,
];
const run = spawnSync('cargo', ['build', '--release', '--locked', '--target', target], {
  cwd: join(root, 'generator'),
  stdio: 'inherit',
  env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') },
});
if (run.status !== 0) process.exit(run.status ?? 1);
copyFileSync(join(root, 'generator/target', target, 'release/delight_generator.wasm'), join(root, 'src/generator.wasm'));
