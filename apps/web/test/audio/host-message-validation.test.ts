import { createDefaultPatch } from '@fm/core';
import { describe, expect, it } from 'vitest';
import { isHostToWorkletMessage } from '../../src/lib/audio/host-message-validation';

describe('isHostToWorkletMessage', () => {
  it('acepta un patch, un param y una nota bien formados', () => {
    expect(isHostToWorkletMessage({ type: 'patch', patch: createDefaultPatch() })).toBe(true);
    expect(isHostToWorkletMessage({ type: 'param', path: 'operators.0.outputLevel', value: 50 })).toBe(true);
    expect(isHostToWorkletMessage({ type: 'note', on: true, note: 60, velocity: 100 })).toBe(true);
  });

  it('acepta una nota con atFrame numérico finito, y la rechaza sin atFrame en absoluto (undefined es válido: el campo es opcional)', () => {
    expect(isHostToWorkletMessage({ type: 'note', on: true, note: 60, velocity: 100, atFrame: 128 })).toBe(true);
    expect(isHostToWorkletMessage({ type: 'note', on: true, note: 60, velocity: 100, atFrame: undefined })).toBe(true);
  });

  it('rechaza formas básicamente inválidas', () => {
    expect(isHostToWorkletMessage(null)).toBe(false);
    expect(isHostToWorkletMessage('note')).toBe(false);
    expect(isHostToWorkletMessage({ type: 'unknown' })).toBe(false);
    expect(isHostToWorkletMessage({ type: 'note', on: true, note: 60 })).toBe(false); // sin velocity
    expect(isHostToWorkletMessage({ type: 'param', path: 'x', value: 'no-numerico' })).toBe(false);
  });

  // Regresión: sin este chequeo, un `atFrame: Infinity` colado por `postMessage`
  // deja el evento reencolándose para siempre en `FmWorkletCore.process` (nunca
  // `relative < blockSize`) — cola sin límite, y si es un noteOff, una nota que
  // nunca se libera. Un `NaN` u otro no-finito, en cambio, colapsaba
  // silenciosamente a offset 0 en vez de ser rechazado en este límite.
  it('rechaza una nota con atFrame no finito o no numérico', () => {
    expect(isHostToWorkletMessage({ type: 'note', on: true, note: 60, velocity: 100, atFrame: Infinity })).toBe(false);
    expect(isHostToWorkletMessage({ type: 'note', on: false, note: 60, velocity: 0, atFrame: -Infinity })).toBe(false);
    expect(isHostToWorkletMessage({ type: 'note', on: true, note: 60, velocity: 100, atFrame: Number.NaN })).toBe(false);
    expect(isHostToWorkletMessage({ type: 'note', on: true, note: 60, velocity: 100, atFrame: '128' })).toBe(false);
    expect(isHostToWorkletMessage({ type: 'note', on: true, note: 60, velocity: 100, atFrame: null })).toBe(false);
  });

  // Regresión: sin `Number.isInteger`, un `atFrame` finito pero fraccionario
  // (p.ej. 63.5) pasaba la validación y caía en `clampFrameOffset`
  // (worklet-core.ts), que trata cualquier no-entero igual que uno fuera de
  // rango: colapsa silenciosamente a offset 0 (hasta un bloque entero
  // adelantado) en vez de sonar cerca de la muestra pedida.
  it('rechaza una nota con atFrame finito pero no entero', () => {
    expect(isHostToWorkletMessage({ type: 'note', on: true, note: 60, velocity: 100, atFrame: 63.5 })).toBe(false);
  });

  // Regresión: `note`/`velocity` sólo se chequeaban con `typeof === 'number'`,
  // sin `Number.isFinite` — a diferencia de `patch`/`param`, un `note`/`velocity`
  // no finito no tiene ninguna segunda barrera aguas abajo y llega intacto
  // hasta `noteToFrequency` en el motor, que produce NaN y contamina el
  // buffer de salida MEZCLADO de todas las voces activas mientras esa voz
  // suena — el "silencio irrecuperable sin recarga" que este límite existe
  // para evitar.
  it('rechaza una nota con note o velocity no finitos (NaN/Infinity)', () => {
    expect(isHostToWorkletMessage({ type: 'note', on: true, note: Number.NaN, velocity: 100 })).toBe(false);
    expect(isHostToWorkletMessage({ type: 'note', on: true, note: Infinity, velocity: 100 })).toBe(false);
    expect(isHostToWorkletMessage({ type: 'note', on: true, note: 60, velocity: Number.NaN })).toBe(false);
    expect(isHostToWorkletMessage({ type: 'note', on: false, note: 60, velocity: -Infinity })).toBe(false);
  });
});
