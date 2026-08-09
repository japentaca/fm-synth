import type { Patch } from '@fm/core';

/** Tipos de hoja que el patch admite hoy: numéricas, enums de texto y flags. */
export type PatchParamValue = number | string | boolean;

function isIndexSegment(segment: string): boolean {
  return /^\d+$/.test(segment);
}

/**
 * Una hoja sólo acepta un reemplazo escalar del mismo tipo que ya tenía
 * (RF-3, RF-14): sin el chequeo de tipo, un path que hoy resuelve a `mode`
 * (string) podría aceptar un número, o `enabled` (boolean) un string, y el
 * patch resultante violaría el esquema aunque `setPatchParam` lo haya
 * aceptado. El chequeo de `value` escalar es aparte: `current` y `value`
 * siendo ambos `typeof 'object'` no basta, porque eso también es cierto para
 * un array u objeto — sin él, un `value` que cruza el límite del worklet sin
 * el tipado de `PatchParamValue` (p.ej. por `postMessage`) podría reemplazar
 * un subárbol entero (`operators.N.envelope.rates`) en vez de una hoja.
 */
function isScalar(value: unknown): value is PatchParamValue {
  return typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean';
}

function isCompatibleLeaf(current: unknown, value: PatchParamValue): boolean {
  return isScalar(value) && typeof current === typeof value;
}

/**
 * Reemplazo inmutable de una hoja escalar del patch por su path con puntos
 * (p.ej. `operators.2.envelope.rates.0`, `operators.2.mode`). Nunca muta
 * `patch`: RF-30 exige una única representación autoritativa, y mutar
 * in-place arriesgaría que el motor lea un objeto a medio actualizar en
 * medio de un bloque.
 *
 * Devuelve `null` si el path no resuelve a una hoja existente del mismo tipo
 * que `value` — nunca inventa estructura nueva en el patch ni cambia el tipo
 * de una hoja.
 */
export function setPatchParam(patch: Patch, path: string, value: PatchParamValue): Patch | null {
  if (typeof path !== 'string') return null;
  if (typeof value === 'number' && !Number.isFinite(value)) return null;

  const segments = path.split('.');
  if (segments.length === 0 || segments.some((segment) => segment.length === 0)) return null;

  const updated = setAt(patch as unknown, segments, value);
  return updated === UNRESOLVED ? null : (updated as Patch);
}

const UNRESOLVED = Symbol('unresolved-patch-param-path');

function setAt(node: unknown, segments: string[], value: PatchParamValue): unknown {
  const [head, ...rest] = segments;

  if (Array.isArray(node)) {
    if (!isIndexSegment(head)) return UNRESOLVED;
    const index = Number(head);
    if (index < 0 || index >= node.length) return UNRESOLVED;

    if (rest.length === 0) {
      if (!isCompatibleLeaf(node[index], value)) return UNRESOLVED;
      const copy = node.slice();
      copy[index] = value;
      return copy;
    }

    const updatedChild = setAt(node[index], rest, value);
    if (updatedChild === UNRESOLVED) return UNRESOLVED;
    const copy = node.slice();
    copy[index] = updatedChild;
    return copy;
  }

  if (typeof node !== 'object' || node === null) return UNRESOLVED;
  if (isIndexSegment(head)) return UNRESOLVED;

  const record = node as Record<string, unknown>;
  if (!(head in record)) return UNRESOLVED;

  if (rest.length === 0) {
    if (!isCompatibleLeaf(record[head], value)) return UNRESOLVED;
    return { ...record, [head]: value };
  }

  const updatedChild = setAt(record[head], rest, value);
  if (updatedChild === UNRESOLVED) return UNRESOLVED;
  return { ...record, [head]: updatedChild };
}
