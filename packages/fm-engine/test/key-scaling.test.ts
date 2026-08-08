import { createDefaultPatch, type Patch } from '@fm/core';
import { describe, expect, it } from 'vitest';
import { createEngine, renderBlocks } from '../src/index';
import { framesUntilAmplitude, peakAmplitude } from './helpers/measure';

const SAMPLE_RATE = 48_000;

function renderNote(patch: Patch, note: number, velocity: number, frames: number): Float32Array {
  const engine = createEngine({ sampleRate: SAMPLE_RATE });
  engine.setPatch(patch);
  engine.noteOn(note, velocity);

  return renderBlocks(engine, frames);
}

describe('escalado de nivel por tecla (RF-14)', () => {
  /** dB de una ganancia relativa a la de plena escala (nivel de salida 99, sin escalado). */
  function attenuationDb(patch: Patch, note: number): number {
    const reference = peakAmplitude(renderNote(patch, patch.operators[0].levelScaling.breakpoint, 100, 2048));
    const measured = peakAmplitude(renderNote(patch, note, 100, 2048));
    return 20 * Math.log10(measured / reference);
  }

  it('el nivel efectivo varía con la nota, a cada lado del punto de quiebre, de forma independiente', () => {
    const patch = createDefaultPatch();
    // Nivel base por debajo del máximo: dejar margen para que la curva "+" del
    // lado derecho pueda subirlo sin chocar contra el techo de la escala.
    patch.operators[0].outputLevel = 70;
    patch.operators[0].levelScaling = {
      breakpoint: 60,
      leftCurve: 'lin-',
      leftDepth: 20,
      rightCurve: 'lin+',
      rightDepth: 20
    };

    const atBreakpoint = peakAmplitude(renderNote(patch, 60, 100, 2048));
    const belowBreakpoint = peakAmplitude(renderNote(patch, 48, 100, 2048));
    const aboveBreakpoint = peakAmplitude(renderNote(patch, 72, 100, 2048));

    // Izquierda '-': el nivel cae por debajo del quiebre. Derecha '+': sube por encima.
    // Cada lado usa su propia curva sin que el otro la contamine.
    expect(belowBreakpoint).toBeLessThan(atBreakpoint);
    expect(aboveBreakpoint).toBeGreaterThan(atBreakpoint);
  });

  it('a la izquierda del quiebre, una profundidad mayor se aleja más del nivel base, sin saturar (no clampea a silencio)', () => {
    const patch = createDefaultPatch();
    patch.operators[0].levelScaling = {
      breakpoint: 84,
      leftCurve: 'lin-',
      leftDepth: 10,
      rightCurve: 'lin-',
      rightDepth: 0
    };

    // Un punto por octava: cada uno debe atenuar más que el anterior, y ninguno
    // debe llegar a silencio total (magnitud 10 por octava, muy por debajo del
    // techo de la escala interna de 127 pasos).
    const db60 = attenuationDb(patch, 72); // 1 octava
    const db48 = attenuationDb(patch, 60); // 2 octavas
    const db36 = attenuationDb(patch, 48); // 3 octavas

    expect(db60).toBeLessThan(0);
    expect(db48).toBeLessThan(db60);
    expect(db36).toBeLessThan(db48);
    expect(peakAmplitude(renderNote(patch, 48, 100, 2048))).toBeGreaterThan(0);

    // Curva lineal: pasos de atenuación aproximadamente iguales por octava.
    expect(db48 - db60).toBeCloseTo(db36 - db48, 0);
  });

  it('a la derecha del quiebre, una curva "+" hace crecer el nivel en vez de reducirlo', () => {
    const patch = createDefaultPatch();
    patch.operators[0].outputLevel = 50;
    patch.operators[0].levelScaling = {
      breakpoint: 60,
      leftCurve: 'lin-',
      leftDepth: 0,
      rightCurve: 'lin+',
      rightDepth: 20
    };

    const atBreakpoint = peakAmplitude(renderNote(patch, 60, 100, 2048));
    const oneOctaveAbove = peakAmplitude(renderNote(patch, 72, 100, 2048));
    const twoOctavesAbove = peakAmplitude(renderNote(patch, 84, 100, 2048));

    expect(oneOctaveAbove).toBeGreaterThan(atBreakpoint);
    expect(twoOctavesAbove).toBeGreaterThan(oneOctaveAbove);
  });

  it('la curva exponencial se aleja más rápido que la lineal a igual profundidad y distancia', () => {
    // Profundidad moderada: a 3 octavas de distancia, la exponencial ya crece
    // mucho más que la lineal (2^3-1 = 7 veces la profundidad contra 3 veces),
    // pero sin saturar contra el techo de la escala interna — si saturara,
    // ambas curvas rendirían el mismo silencio y la comparación no probaría nada.
    const base = createDefaultPatch();
    base.operators[0].levelScaling = {
      breakpoint: 48,
      leftCurve: 'lin-',
      leftDepth: 0,
      rightCurve: 'lin-',
      rightDepth: 15
    };
    const linearDb = attenuationDb(base, 84); // 3 octavas

    const exponential = createDefaultPatch();
    exponential.operators[0].levelScaling = {
      breakpoint: 48,
      leftCurve: 'lin-',
      leftDepth: 0,
      rightCurve: 'exp-',
      rightDepth: 15
    };
    const exponentialDb = attenuationDb(exponential, 84);

    expect(exponentialDb).toBeLessThan(linearDb);
  });

  it('con profundidad 0 a ambos lados el patch por defecto no cambia (regresión)', () => {
    const patch = createDefaultPatch();

    const low = peakAmplitude(renderNote(patch, 30, 100, 2048));
    const high = peakAmplitude(renderNote(patch, 100, 100, 2048));

    expect(low).toBeCloseTo(1, 2);
    expect(high).toBeCloseTo(1, 2);
  });
});

describe('escalado de velocidad de envolvente (RF-15)', () => {
  function attackFrames(rateScaling: number, note: number): number {
    const patch = createDefaultPatch();
    patch.operators[0].envelope = { rates: [40, 99, 99, 99], levels: [99, 99, 99, 0] };
    patch.operators[0].rateScaling = rateScaling;

    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    engine.setPatch(patch);
    engine.noteOn(note, 100);

    const frames = framesUntilAmplitude(renderBlocks(engine, 65_536), 0.5);
    expect(frames).toBeGreaterThan(0);
    return frames;
  }

  it('un factor de escalado mayor acorta la envolvente en las notas agudas, de forma monótona', () => {
    const HIGH_NOTE = 108;
    const factors = [0, 1, 2, 3, 4, 5, 6, 7];
    const times = factors.map((rateScaling) => attackFrames(rateScaling, HIGH_NOTE));

    for (let i = 1; i < times.length; i += 1) {
      expect(times[i]).toBeLessThanOrEqual(times[i - 1]);
    }
    expect(times[times.length - 1]).toBeLessThan(times[0]);
  });

  it('en la nota más grave el escalado de velocidad no alarga la envolvente', () => {
    const LOW_NOTE = 0;
    const withoutScaling = attackFrames(0, LOW_NOTE);
    const withScaling = attackFrames(7, LOW_NOTE);

    expect(withScaling).toBeLessThanOrEqual(withoutScaling);
  });
});

describe('sensibilidad a la velocidad de pulsación (RF-16)', () => {
  it('con sensibilidad 0 la velocidad MIDI no altera el nivel de salida', () => {
    const patch = createDefaultPatch();
    patch.operators[0].velocitySens = 0;

    const soft = peakAmplitude(renderNote(patch, 69, 1, 2048));
    const hard = peakAmplitude(renderNote(patch, 69, 127, 2048));

    expect(soft).toBe(hard);
  });

  it('con sensibilidad positiva, una velocidad más alta produce un nivel mayor o igual', () => {
    const patch = createDefaultPatch();
    patch.operators[0].velocitySens = 7;

    const soft = peakAmplitude(renderNote(patch, 69, 1, 2048));
    const hard = peakAmplitude(renderNote(patch, 69, 127, 2048));

    expect(hard).toBeGreaterThan(soft);
  });
});
