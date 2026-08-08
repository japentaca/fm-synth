import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));

/** El compilador que usa el workspace, no uno cualquiera del PATH. */
const tscPath = join(dirname(createRequire(import.meta.url).resolve('typescript')), '../bin/tsc');

function typecheck(project: string) {
  return spawnSync(process.execPath, [tscPath, '-p', join(packageRoot, project)], {
    encoding: 'utf8'
  });
}

describe('aislamiento del motor (RNF-6)', () => {
  it(
    'el typecheck falla ante una referencia al DOM',
    () => {
      const result = typecheck('tsconfig.isolation.json');

      expect(result.status).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('document');
    },
    60_000
  );
});
