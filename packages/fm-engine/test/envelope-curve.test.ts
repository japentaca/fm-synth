import type { EnvelopeSpec, Stages } from '@fm/core';
import { describe, expect, it } from 'vitest';
import {
  computeEnvelopeCurve,
  rateForStageDuration,
  rateStepsPerSecond,
  scaleOutputLevel,
  SUSTAIN_HOLD_SECONDS
} from '../src/index';

function spec(rates: Stages, levels: Stages): EnvelopeSpec {
  return { rates, levels };
}

describe('curva de envolvente para el editor gráfico (RF-27)', () => {
  it('produce exactamente cuatro puntos de quiebre, uno por etapa, con los niveles del patch', () => {
    const curve = computeEnvelopeCurve(spec([50, 40, 30, 60], [99, 70, 40, 0]));

    expect(curve.breakpoints).toHaveLength(4);
    expect(curve.breakpoints.map((bp) => bp.stage)).toEqual([0, 1, 2, 3]);
    expect(curve.breakpoints[0].level).toBeCloseTo(99, 0);
    expect(curve.breakpoints[1].level).toBeCloseTo(70, 0);
    expect(curve.breakpoints[2].level).toBeCloseTo(40, 0);
    expect(curve.breakpoints[3].level).toBeCloseTo(0, 0);
  });

  it('los puntos de quiebre avanzan en el tiempo en orden estricto', () => {
    const curve = computeEnvelopeCurve(spec([50, 50, 50, 50], [99, 80, 60, 20]));

    const times = curve.breakpoints.map((bp) => bp.time);
    expect(times[0]).toBeGreaterThan(0);
    for (let i = 1; i < times.length; i += 1) {
      expect(times[i]).toBeGreaterThan(times[i - 1]);
    }
  });

  it('el sostenido se muestra durante SUSTAIN_HOLD_SECONDS antes de la liberación', () => {
    const curve = computeEnvelopeCurve(spec([99, 99, 99, 50], [99, 99, 50, 0]));

    const sustainBreakpoint = curve.breakpoints[2];
    const beforeSustain = curve.points.filter((point) => point.time < sustainBreakpoint.time - 1e-9);
    const decay2End = beforeSustain[beforeSustain.length - 1];
    expect(decay2End).toBeDefined();
    expect(sustainBreakpoint.time - (decay2End?.time ?? 0)).toBeLessThanOrEqual(SUSTAIN_HOLD_SECONDS + 1e-6);
  });

  it('una envolvente con release ascendente se dibuja ascendente', () => {
    const curve = computeEnvelopeCurve(spec([99, 99, 99, 40], [99, 99, 20, 90]));

    const sustainBreakpoint = curve.breakpoints[2];
    const releasePoints = curve.points.filter((point) => point.time >= sustainBreakpoint.time);

    expect(releasePoints.length).toBeGreaterThan(1);
    for (let i = 1; i < releasePoints.length; i += 1) {
      expect(releasePoints[i].level).toBeGreaterThanOrEqual(releasePoints[i - 1].level - 1e-9);
    }
    expect(releasePoints[releasePoints.length - 1].level).toBeGreaterThan(releasePoints[0].level);
  });

  it('una envolvente con release descendente se dibuja descendente', () => {
    const curve = computeEnvelopeCurve(spec([99, 99, 99, 40], [99, 99, 90, 0]));

    const sustainBreakpoint = curve.breakpoints[2];
    const releasePoints = curve.points.filter((point) => point.time >= sustainBreakpoint.time);

    expect(releasePoints[releasePoints.length - 1].level).toBeLessThan(releasePoints[0].level);
  });

  it('no genera un número desmedido de puntos incluso con la etapa más lenta posible', () => {
    const curve = computeEnvelopeCurve(spec([0, 0, 0, 0], [99, 50, 20, 0]));

    expect(curve.points.length).toBeLessThan(20_000);
    expect(curve.breakpoints).toHaveLength(4);
  });

  it('una etapa sin distancia (nivel igual al anterior) no rompe el trazado', () => {
    const curve = computeEnvelopeCurve(spec([99, 99, 99, 99], [50, 50, 50, 50]));

    expect(curve.breakpoints).toHaveLength(4);
    expect(curve.breakpoints.every((bp) => Math.round(bp.level) === 50)).toBe(true);
  });
});

describe('rateForStageDuration — inversa para el arrastre horizontal (RF-27)', () => {
  it('recupera exactamente la velocidad original a partir de la duración analítica que le corresponde', () => {
    // Duración analítica (distancia en la escala interna / pasos por segundo de la tabla del
    // motor), no la del trazado: el trazado cuantiza el tiempo a su propio paso de muestreo
    // adaptativo (bueno para dibujar, no para probar la inversa exacta de la tabla de tasas).
    for (const rate of [0, 10, 40, 70, 99]) {
      const distance = Math.abs(scaleOutputLevel(80) - scaleOutputLevel(0));
      const duration = distance / rateStepsPerSecond(rate);
      const recovered = rateForStageDuration(0, 80, duration);
      expect(recovered).toBe(rate);
    }
  });

  it('con niveles iguales (distancia cero) no divide por cero y pide la velocidad más rápida', () => {
    // Distancia cero es "ya llegó": la velocidad no importa para el sonido, pero debe ser
    // MAX_RATE (99) y no 0 (la más lenta) — 0 forzaría un arrastre posterior que sí separe los
    // niveles a tardar el barrido completo de ~40s sin que el usuario lo haya pedido.
    expect(() => rateForStageDuration(50, 50, 1)).not.toThrow();
    expect(rateForStageDuration(50, 50, 1)).toBe(99);
  });

  it('con duración cero o negativa no divide por cero y pide la velocidad más rápida', () => {
    expect(() => rateForStageDuration(0, 99, 0)).not.toThrow();
    expect(rateForStageDuration(0, 99, 0)).toBe(99);
    expect(rateForStageDuration(0, 99, -1)).toBe(99);
  });
});
