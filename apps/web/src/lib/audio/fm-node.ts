import type { Patch } from '@fm/core';
import { base } from '$app/paths';
import type { HostToWorkletMessage, WorkletMetricsMessage } from './messages';
import type { PatchParamValue } from './patch-param';
import { FM_SYNTH_PROCESSOR_NAME } from './processor-name';

// `fm-processor.ts` se compila aparte (scripts/build-worklet.mjs) a
// static/fm-processor.js: `audioWorklet.addModule` necesita servirlo con
// Content-Type de JavaScript, y dejar que Vite lo bundlee implícitamente vía
// `new URL(..., import.meta.url)` lo mete en su pipeline de assets, que
// adivina el MIME por la extensión FUENTE — `.ts` colisiona con el tipo de
// video "MPEG transport stream" y el navegador rechaza el módulo.
const WORKLET_MODULE_URL = `${base}/fm-processor.js`;

export interface EngineMetricsSnapshot {
  activeVoices: number;
  blocksProcessed: number;
}

export type MetricsListener = (metrics: EngineMetricsSnapshot) => void;

/**
 * `isHostToWorkletMessage` (el límite del worklet) exige `atFrame` entero;
 * un valor no finito se descarta a `undefined` (el evento cae al frame 0 de
 * respaldo, en vez de que el mensaje ENTERO se rechace en el límite).
 */
function roundAtFrame(atFrame: number | undefined): number | undefined {
  if (atFrame === undefined || !Number.isFinite(atFrame)) return undefined;
  return Math.round(atFrame);
}

// Guarda la PROMESA en curso, no sólo si ya terminó: si dos llamadores piden
// el nodo para el mismo contexto antes de que el primer `addModule` resuelva,
// comprobar-y-marcar-después-del-await deja una ventana donde ambos ven "no
// registrado todavía" y ambos llaman `addModule` — y `registerProcessor` no
// tolera un segundo registro del mismo nombre, así que uno de los dos
// rechazaría pese a que este helper promete ser idempotente (RT-2).
const registrations = new WeakMap<BaseAudioContext, Promise<void>>();

/**
 * Registra el módulo del worklet en el contexto dado. Idempotente por
 * contexto, incluso con llamadas concurrentes: RT-2 exige una única
 * instancia de worklet, así que este helper nunca deja que dos llamadas para
 * el mismo `AudioContext` disparen dos `addModule` en paralelo.
 */
export async function loadFmSynthWorkletModule(context: BaseAudioContext): Promise<void> {
  const existing = registrations.get(context);
  if (existing !== undefined) return existing;

  const registration = context.audioWorklet.addModule(WORKLET_MODULE_URL);
  registrations.set(context, registration);
  return registration;
}

/**
 * Nodo del hilo principal. Ningún parámetro es un `AudioParam`
 * automatizable (RT-3): todo viaja por `port.postMessage`, en los formatos
 * que declara el protocolo (`patch`, `param`, `note`).
 */
export class FmSynthNode extends AudioWorkletNode {
  private metricsListener: MetricsListener | null = null;

  constructor(context: BaseAudioContext) {
    super(context, FM_SYNTH_PROCESSOR_NAME, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1]
    });

    this.port.onmessage = (event: MessageEvent<WorkletMetricsMessage>) => {
      if (event.data.type === 'metrics') {
        this.metricsListener?.(event.data);
      }
    };
  }

  onMetrics(listener: MetricsListener | null): void {
    this.metricsListener = listener;
  }

  setPatch(patch: Patch): void {
    this.send({ type: 'patch', patch });
  }

  setParam(path: string, value: PatchParamValue): void {
    this.send({ type: 'param', path, value });
  }

  /**
   * `atFrame`: frame absoluto en `context.currentTime * context.sampleRate`
   * (RF-22). El límite del worklet (`isHostToWorkletMessage`) exige que sea
   * un entero — se redondea acá, en el único punto de entrada público de
   * `atFrame`, para que un llamador que pase un valor fraccionario (p.ej. sin
   * pasar por `Math.round` como sí hace `NoteRouter`) no vea su evento
   * descartado entero en el límite en vez de sonar cerca de la muestra pedida.
   */
  noteOn(note: number, velocity: number, atFrame?: number): void {
    this.send({ type: 'note', on: true, note, velocity, atFrame: roundAtFrame(atFrame) });
  }

  noteOff(note: number, atFrame?: number): void {
    this.send({ type: 'note', on: false, note, velocity: 0, atFrame: roundAtFrame(atFrame) });
  }

  private send(message: HostToWorkletMessage): void {
    this.port.postMessage(message);
  }
}

/** Registra el módulo (si hace falta) y construye el nodo listo para usar. */
export async function createFmSynthNode(context: BaseAudioContext): Promise<FmSynthNode> {
  await loadFmSynthWorkletModule(context);
  return new FmSynthNode(context);
}
