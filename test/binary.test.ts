// The single binary does everything with nothing else on the computer.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '..');

test('the binary works on its own', () => {
  const built = spawnSync(process.execPath, ['scripts/binary.ts'], { cwd: root, encoding: 'utf8' });
  assert.equal(built.status, 0, built.stderr);
  mkdirSync(join(root, '.context'), { recursive: true });
  const dir = mkdtempSync(join(root, '.context/binary-'));
  try {
    cpSync(join(root, 'examples'), join(dir, 'examples'), { recursive: true });
    const program = join(root, 'dist', process.platform === 'win32' ? 'delight.exe' : 'delight');
    const run = (...args: string[]) => {
      // No PATH: it cannot start another program.
      const r = spawnSync(program, args, { cwd: dir, env: { PATH: '' }, encoding: 'utf8', maxBuffer: 1 << 26 });
      assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
      return r.stdout;
    };
    for (const name of ['todos', 'flags']) {
      assert.equal(run('generate', `examples/${name}/app.delight`), readFileSync(join(root, `examples/${name}/app.json`), 'utf8'));
    }
    run('generate', '-o', 'out', 'delight/api', 'delight/store');
    const files = readdirSync(join(root, 'tree-sitter'), { recursive: true, encoding: 'utf8', withFileTypes: true });
    for (const f of files.filter((f) => f.isFile())) {
      const path = join(f.parentPath, f.name);
      const ours = join(dir, 'out', path.slice(join(root, 'tree-sitter').length + 1));
      assert.equal(readFileSync(ours, 'utf8'), readFileSync(path, 'utf8'), ours);
    }
    run('format', '--check', 'examples');
    run('verify', 'examples', 'delight/api', 'delight/store');
  } finally {
    rmSync(dir, { recursive: true });
  }
});
