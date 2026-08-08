import type { Curve, LevelScaling, Operator } from '@fm/core';
import { MAX_SCALED_LEVEL, scaleOutputLevel, scaledLevelToGain } from './level';

/**
 * Escalado por tecla, por velocidad de envolvente y sensibilidad a la
 * pulsación — RF-14, RF-15, RF-16.
 *
 * RF-17 (sensibilidad a la modulación de amplitud del LFO) queda fuera de este
 * módulo: `operatorGain` calcula la ganancia base del operador sin ella, y es
 * `lfoAmplitudeGain` (lfo.ts) quien la aplica muestra a muestra en
 * `renderVoiceInto`, porque depende del valor corriente del LFO, no de la nota
 * ni de la velocidad de pulsación como los otros tres factores de este
 * archivo.
 */

const SEMITONES_PER_OCTAVE = 12;

function clampNote(note: number): number {
  if (!Number.isFinite(note)) return 0;
  return Math.min(127, Math.max(0, note));
}

/** Pasos de la escala interna, acotados al rango que `scaledLevelToGain` espera. */
function clampSteps(steps: number): number {
  if (!Number.isFinite(steps)) return 0;
  return Math.min(MAX_SCALED_LEVEL, Math.max(0, steps));
}

/**
 * Magnitud sin signo de la curva de escalado por tecla, en pasos de la
 * escala interna de nivel (RF-14). La exponencial crece más rápido que la
 * lineal a partir de la misma profundidad y distancia. El valor exacto se
 * calibra contra el instrumento de referencia cuando haya mediciones —mismo
 * criterio que `DETUNE_CENTS_PER_STEP` en frequency.ts—; el orden de
 * magnitud y la monotonía son los que pide el criterio de aceptación.
 */
function curveMagnitude(curve: Curve, octaves: number, depth: number): number {
  const isExponential = curve === 'exp-' || curve === 'exp+';
  const shape = isExponential ? 2 ** octaves - 1 : octaves;
  return depth * shape;
}

/**
 * Desplazamiento de nivel, en pasos de la escala interna, por el escalado de
 * nivel por tecla (RF-14): a cada lado del punto de quiebre, con su propia
 * curva y profundidad. En el punto de quiebre no hay desplazamiento.
 *
 * Acotado a ±`MAX_SCALED_LEVEL`: la profundidad exponencial crece sin límite
 * con la distancia en octavas, y esta función es pública (se exporta para
 * quien necesite el desplazamiento crudo, por ejemplo un editor de la curva),
 * así que no puede confiar en que el único llamador de hoy (`operatorGain`)
 * vuelva a acotar la magnitud antes de usarla.
 */
export function keyLevelScalingSteps(scaling: LevelScaling, note: number): number {
  const semitones = clampNote(note) - scaling.breakpoint;
  if (semitones === 0) return 0;

  const octaves = Math.abs(semitones) / SEMITONES_PER_OCTAVE;
  const curve = semitones < 0 ? scaling.leftCurve : scaling.rightCurve;
  const depth = semitones < 0 ? scaling.leftDepth : scaling.rightDepth;
  const sign = curve.endsWith('+') ? 1 : -1;

  const magnitude = Math.min(MAX_SCALED_LEVEL, curveMagnitude(curve, octaves, depth));
  // Evita el -0 de `sign * 0` cuando la profundidad es 0: mismo silencio de
  // desplazamiento, sin una rareza aritmética que un llamador pueda notar.
  return magnitude === 0 ? 0 : sign * magnitude;
}

/**
 * Pasos de rate por unidad de `rateScaling`, en la nota más aguda del
 * teclado (RF-15). Calibración deferida, mismo criterio que
 * `DETUNE_CENTS_PER_STEP`.
 */
const RATE_SCALING_STEPS_PER_UNIT = 4;

const HIGHEST_MIDI_NOTE = 127;

/**
 * Bono de velocidad de etapa, en la misma escala 0–99 que `rate` (RF-15):
 * crece con la nota y con `rateScaling`, nunca la reduce. `rateStepsPerSecond`
 * ya acota la suma resultante, así que no hace falta clampear acá.
 */
export function envelopeRateScalingBonus(rateScaling: number, note: number): number {
  if (!(rateScaling > 0)) return 0;

  const notePosition = clampNote(note) / HIGHEST_MIDI_NOTE;
  return rateScaling * notePosition * RATE_SCALING_STEPS_PER_UNIT;
}

/** Pasos de atenuación por unidad de `velocitySens`, en la velocidad MIDI más baja (RF-16). */
const VELOCITY_SENS_STEPS_PER_UNIT = 8;

const MAX_MIDI_VELOCITY = 127;

/**
 * Desplazamiento de nivel por sensibilidad a la velocidad de pulsación
 * (RF-16): atenúa hacia las velocidades bajas, en pasos de la escala
 * interna. Con sensibilidad 0 el resultado es siempre 0 —exacto, no
 * aproximado, tal como pide el criterio de aceptación— sea cual sea la
 * velocidad.
 */
export function velocityLevelSteps(velocitySens: number, velocity: number): number {
  if (!(velocitySens > 0)) return 0;

  const clampedVelocity = Number.isFinite(velocity)
    ? Math.min(MAX_MIDI_VELOCITY, Math.max(0, velocity))
    : 0;
  const shortfall = 1 - clampedVelocity / MAX_MIDI_VELOCITY;

  return -velocitySens * VELOCITY_SENS_STEPS_PER_UNIT * shortfall;
}

/**
 * Ganancia lineal efectiva de un operador para una nota y una velocidad
 * dadas: compone el nivel de salida base con el escalado por tecla (RF-14) y
 * la sensibilidad a la velocidad (RF-16) en la misma escala interna de
 * `level.ts` antes de convertir a ganancia, para que los tres factores
 * compartan la curva no lineal en dB que ya usa el resto del motor.
 */
export function operatorGain(operator: Operator, note: number, velocity: number): number {
  const steps =
    scaleOutputLevel(operator.outputLevel) +
    keyLevelScalingSteps(operator.levelScaling, note) +
    velocityLevelSteps(operator.velocitySens, velocity);

  return scaledLevelToGain(clampSteps(steps));
}
