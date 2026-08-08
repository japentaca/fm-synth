import { createDefaultPatch, type Patch } from '@fm/core';
import { describe, expect, it } from 'vitest';
import { createEngine, DEFAULT_BLOCK_SIZE, DEFAULT_POLYPHONY } from '../src/index';

/**
 * El camino de audio no reserva memoria ni depende del recolector de basura
 * (RNF-4): todo lo que toca `process` se reserva en `createEngine`. La
 * verificación es un perfil, no una lectura de código (AD-15, mismo espíritu
 * que la cota de excursión de RNF-2): fuerza una recolección, corre un lote
 * grande de `process`/`noteOn`/`noteOff` ya con el JIT caliente, fuerza otra
 * recolección, y exige que el heap no haya crecido.
 *
 * `heapUsed` por sí solo no alcanza: un `Float32Array`/`ArrayBuffer` nuevo por
 * llamada —justo el tipo de reserva que este motor evita a propósito— vive
 * fuera del heap de V8 y no lo mueve. `arrayBuffers` (subconjunto de
 * `external` en `process.memoryUsage()`) es lo que sí lo reporta, así que la
 * prueba vigila los dos contadores, no sólo uno.
 *
 * Requiere que el proceso de Node tenga `--expose-gc` (`vitest.config.ts`
 * pasa el flag vía `execArgv`); sin él, `global.gc` no existe y esta prueba
 * no puede forzar la recolección que necesita para no ser ruido.
 */

function gc(): void {
  const globalGc = (globalThis as typeof globalThis & { gc?: () => void }).gc;
  if (typeof globalGc !== 'function') {
    throw new Error(
      'esta prueba requiere Node arrancado con --expose-gc; revisar execArgv en vitest.config.ts'
    );
  }
  globalGc();
}

function fullLoadPatch(): Patch {
  const patch = createDefaultPatch();
  for (const operator of patch.operators) {
    operator.enabled = true;
    operator.outputLevel = 99;
  }
  return patch;
}

describe('el camino de audio no reserva memoria (RNF-4)', () => {
  it(
    'process(), noteOn y noteOff no crecen el heap una vez caliente el JIT',
    () => {
      const sampleRate = 48_000;
      const polyphony = DEFAULT_POLYPHONY;
      const engine = createEngine({ sampleRate, polyphony, blockSize: DEFAULT_BLOCK_SIZE });
      engine.setPatch(fullLoadPatch());

      const block = new Float32Array(DEFAULT_BLOCK_SIZE);

      // Alterna proceso con robo de voces y disparos con offset de muestra:
      // ejercita la cola de eventos y el robo, no sólo el render en régimen.
      // La cadencia de disparos es deliberadamente baja: las 16 voces a
      // carga completa (6 operadores al máximo) ya cuestan lo suyo por
      // bloque (línea base de RNF-5), y este test necesita muchas
      // iteraciones para que una reserva pequeña por llamada sea visible
      // contra el ruido del heap, no unas pocas notas por iteración.
      const MEASURED_ITERATIONS = 8_000;

      function cycle(iterations: number): void {
        for (let i = 0; i < iterations; i += 1) {
          if (i % 200 === 0) {
            const note = 40 + (i % (polyphony * 2));
            engine.noteOn(note, 100, i % DEFAULT_BLOCK_SIZE);
          }
          if (i % 350 === 0) {
            const note = 40 + ((i + 5) % (polyphony * 2));
            engine.noteOff(note, (i + 1) % DEFAULT_BLOCK_SIZE);
          }
          engine.process(block);
        }
      }

      // Calienta el JIT: las primeras pasadas por cada rama compilan y
      // establecen las formas ocultas; no son representativas del régimen
      // permanente que este test verifica.
      cycle(1_000);

      gc();
      const before = process.memoryUsage();

      cycle(MEASURED_ITERATIONS);

      gc();
      const after = process.memoryUsage();

      const heapGrowth = after.heapUsed - before.heapUsed;
      expect(
        heapGrowth,
        `el heap de V8 creció ${heapGrowth} bytes tras ${MEASURED_ITERATIONS} iteraciones de process()/noteOn/noteOff`
      ).toBeLessThan(256 * 1024);

      // `arrayBuffers` cubre lo que `heapUsed` no ve: un `Float32Array` u
      // otro buffer nuevo por llamada crecería acá aunque el heap de V8
      // quedara plano.
      const arrayBufferGrowth = after.arrayBuffers - before.arrayBuffers;
      expect(
        arrayBufferGrowth,
        `los buffers fuera del heap crecieron ${arrayBufferGrowth} bytes tras ${MEASURED_ITERATIONS} iteraciones de process()/noteOn/noteOff`
      ).toBeLessThan(256 * 1024);
    },
    30_000
  );
});
