import type { Patch } from '@fm/core';

function isIndexSegment(segment: string): boolean {
  return /^\d+$/.test(segment);
}

/**
 * Reemplazo inmutable de una hoja numérica del patch por su path con puntos
 * (p.ej. `operators.2.envelope.rates.0`). Nunca muta `patch`: RF-30 exige una
 * única representación autoritativa, y mutar in-place arriesgaría que el
 * motor lea un objeto a medio actualizar en medio de un bloque.
 *
 * Devuelve `null` si el path no resuelve a una hoja numérica existente —
 * nunca inventa estructura nueva en el patch.
 */
export function setPatchParam(patch: Patch, path: string, value: number): Patch | null {
  if (typeof path !== 'string' || !Number.isFinite(value)) return null;

  const segments = path.split('.');
  if (segments.length === 0 || segments.some((segment) => segment.length === 0)) return null;

  const updated = setAt(patch as unknown, segments, value);
  return updated === UNRESOLVED ? null : (updated as Patch);
}

const UNRESOLVED = Symbol('unresolved-patch-param-path');

function setAt(node: unknown, segments: string[], value: number): unknown {
  const [head, ...rest] = segments;

  if (Array.isArray(node)) {
    if (!isIndexSegment(head)) return UNRESOLVED;
    const index = Number(head);
    if (index < 0 || index >= node.length) return UNRESOLVED;

    if (rest.length === 0) {
      if (typeof node[index] !== 'number') return UNRESOLVED;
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
    if (typeof record[head] !== 'number') return UNRESOLVED;
    return { ...record, [head]: value };
  }

  const updatedChild = setAt(record[head], rest, value);
  if (updatedChild === UNRESOLVED) return UNRESOLVED;
  return { ...record, [head]: updatedChild };
}
