/// <reference path="./audio-worklet-global.d.ts" />

import type { HostToWorkletMessage, WorkletMetricsMessage } from './messages';
import { FM_SYNTH_PROCESSOR_NAME } from './processor-name';
import { FmWorkletCore } from './worklet-core';

/** Cada cuántos bloques se reporta una medición: cada uno sería ruido en el port sin aportar nada nuevo. */
const METRICS_INTERVAL_BLOCKS = 20;

/**
 * Valida la forma completa del mensaje, no sólo `type`: es el límite real
 * entre lo que llega por `postMessage` —potencialmente cualquier cosa— y lo
 * que el motor puede recibir. Un `param` con `path` no-string o `value` no
 * numérico, colado más allá de un chequeo superficial, corrompería la cola
 * de mensajes pendientes de `FmWorkletCore` de forma permanente (§4.1).
 */
function isHostToWorkletMessage(value: unknown): value is HostToWorkletMessage {
  if (typeof value !== 'object' || value === null || !('type' in value)) return false;

  switch (value.type) {
    case 'patch':
      return 'patch' in value && typeof value.patch === 'object' && value.patch !== null;
    case 'param':
      return (
        'path' in value &&
        typeof value.path === 'string' &&
        'value' in value &&
        typeof value.value === 'number'
      );
    case 'note':
      return (
        'on' in value &&
        typeof value.on === 'boolean' &&
        'note' in value &&
        typeof value.note === 'number' &&
        'velocity' in value &&
        typeof value.velocity === 'number'
      );
    default:
      return false;
  }
}

/**
 * Única instancia de worklet, sin asignación por voz (RT-1, RT-2). Todo lo
 * que hace de verdad vive en `FmWorkletCore`, testeable sin este ámbito
 * global; acá sólo se cablea la mensajería y el grafo nativo de Web Audio.
 */
class FmSynthProcessor extends AudioWorkletProcessor {
  private readonly core: FmWorkletCore;
  private blocksSinceLastMetrics = METRICS_INTERVAL_BLOCKS;

  constructor() {
    super();
    this.core = new FmWorkletCore({ sampleRate });

    this.port.onmessage = (event: MessageEvent) => {
      // Un mensaje malformado no puede tirar abajo el hilo de audio: eso
      // sería el silencio irrecuperable sin recarga que la validación de
      // límite existe para evitar.
      try {
        const data: unknown = event.data;
        if (isHostToWorkletMessage(data)) {
          this.core.handleMessage(data);
        }
      } catch {
        // Se descarta: seguir sonando con el último estado válido es mejor
        // que morir por un mensaje malo.
      }
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    try {
      const channels = outputs[0] ?? [];
      const primary = channels[0];
      if (primary === undefined) return true;

      const metrics = this.core.process(primary);

      // Duplicar mono al resto de los canales si el nodo se conectó a una
      // salida con más de uno: sin esto sonaría sólo por el canal 0.
      for (let channel = 1; channel < channels.length; channel += 1) {
        channels[channel].set(primary);
      }

      this.blocksSinceLastMetrics += 1;
      if (this.blocksSinceLastMetrics >= METRICS_INTERVAL_BLOCKS) {
        this.blocksSinceLastMetrics = 0;
        // Sólo mediciones por el port — nunca el patch (AD-19). El bloque de
        // salida ya salió por el grafo nativo, arriba.
        const message: WorkletMetricsMessage = {
          type: 'metrics',
          activeVoices: metrics.activeVoices,
          blocksProcessed: metrics.blocksProcessed
        };
        this.port.postMessage(message);
      }
    } catch {
      // Nunca dejar que una excepción mate el processor: eso apaga el
      // worklet para siempre, sin forma de recuperarlo sin recargar.
    }

    // Instancia persistente (RT-2): siempre viva, nunca se apaga sola.
    return true;
  }
}

registerProcessor(FM_SYNTH_PROCESSOR_NAME, FmSynthProcessor);
