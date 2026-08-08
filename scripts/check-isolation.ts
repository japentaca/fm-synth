/**
 * Comprobación de aislamiento del motor (RNF-6, §7.6).
 *
 * El typecheck de fm-core y fm-engine ya rechaza el DOM: sus tsconfig compilan
 * con lib ES2022 y sin tipos ambientales. Lo que el typecheck NO puede atrapar
 * es un import de Svelte o de SvelteKit, porque el hoisting del workspace deja
 * esos paquetes resolubles desde cualquier lado. Eso se comprueba acá.
 *
 * Se ejecuta con `node scripts/check-isolation.ts` — Node 24 corre TypeScript
 * directamente, sin build intermedio.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Paquetes que no pueden depender del navegador ni del framework. */
export const ISOLATED_PACKAGES = ['packages/fm-core', 'packages/fm-engine'];

const FORBIDDEN_SPECIFIERS = [
  /^svelte(\/|$)/,
  /^@sveltejs\//,
  /^vite(\/|$)/,
  /^jsdom(\/|$)/,
  /^happy-dom(\/|$)/
];

/** Único origen admitido de dependencias: los otros paquetes del workspace. */
const ALLOWED_DEPENDENCY_PREFIX = '@fm/';

const IMPORT_SPECIFIER = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*['"]([^'"]+)['"]/g;

export interface Violation {
  file: string;
  detail: string;
}

export function findImportSpecifiers(source: string): string[] {
  const specifiers: string[] = [];
  for (const match of source.matchAll(IMPORT_SPECIFIER)) {
    const specifier = match[1];
    if (specifier !== undefined) {
      specifiers.push(specifier);
    }
  }
  return specifiers;
}

export function findForbiddenSpecifiers(source: string): string[] {
  return findImportSpecifiers(source).filter((specifier) =>
    FORBIDDEN_SPECIFIERS.some((pattern) => pattern.test(specifier))
  );
}

function listTypeScriptFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listTypeScriptFiles(path));
    } else if (entry.name.endsWith('.ts')) {
      files.push(path);
    }
  }
  return files;
}

function readJson(path: string): Record<string, unknown> {
  // Los tsconfig llevan comentarios: se quitan antes de parsear.
  const text = readFileSync(path, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  return JSON.parse(text) as Record<string, unknown>;
}

function checkManifest(packageDir: string, label: string): Violation[] {
  const manifest = readJson(join(packageDir, 'package.json'));
  const violations: Violation[] = [];

  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    const declared = manifest[field];
    if (declared === undefined) continue;

    for (const name of Object.keys(declared as Record<string, string>)) {
      if (!name.startsWith(ALLOWED_DEPENDENCY_PREFIX)) {
        violations.push({
          file: `${label}/package.json`,
          detail: `${field} declara "${name}"; sólo se admiten paquetes ${ALLOWED_DEPENDENCY_PREFIX}*`
        });
      }
    }
  }

  return violations;
}

function checkTsconfig(packageDir: string, label: string): Violation[] {
  const config = readJson(join(packageDir, 'tsconfig.json'));
  const options = (config['compilerOptions'] ?? {}) as Record<string, unknown>;
  const violations: Violation[] = [];
  const file = `${label}/tsconfig.json`;

  const lib = options['lib'];
  if (!Array.isArray(lib)) {
    violations.push({ file, detail: 'no declara "lib": hereda las libs por defecto, que incluyen DOM' });
  } else if (lib.some((entry) => String(entry).toLowerCase().includes('dom'))) {
    violations.push({ file, detail: `"lib" incluye DOM: ${JSON.stringify(lib)}` });
  }

  const types = options['types'];
  if (!Array.isArray(types) || types.length > 0) {
    violations.push({
      file,
      detail: 'debe declarar "types": [] para no arrastrar tipos ambientales del entorno'
    });
  }

  return violations;
}

function checkSources(packageDir: string, repoRoot: string): Violation[] {
  const violations: Violation[] = [];

  for (const path of listTypeScriptFiles(join(packageDir, 'src'))) {
    for (const specifier of findForbiddenSpecifiers(readFileSync(path, 'utf8'))) {
      violations.push({
        file: relative(repoRoot, path).replaceAll('\\', '/'),
        detail: `importa "${specifier}"`
      });
    }
  }

  return violations;
}

export function runIsolationCheck(repoRoot: string): Violation[] {
  return ISOLATED_PACKAGES.flatMap((label) => {
    const packageDir = join(repoRoot, label);
    return [
      ...checkManifest(packageDir, label),
      ...checkTsconfig(packageDir, label),
      ...checkSources(packageDir, repoRoot)
    ];
  });
}

export function repoRootFromHere(): string {
  return fileURLToPath(new URL('..', import.meta.url));
}

function main(): void {
  const violations = runIsolationCheck(repoRootFromHere());

  if (violations.length === 0) {
    console.log(`Aislamiento OK: ${ISOLATED_PACKAGES.join(', ')} no dependen del navegador ni del framework.`);
    return;
  }

  console.error('El aislamiento del motor está roto (RNF-6):');
  for (const violation of violations) {
    console.error(`  ${violation.file}: ${violation.detail}`);
  }
  process.exitCode = 1;
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main();
}
