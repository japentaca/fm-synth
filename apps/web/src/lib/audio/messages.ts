import type { Patch } from '@fm/core';
import type { PatchParamValue } from './patch-param';

/**
 * Mensajería host → worklet (RT-3, AD-17). Sin AudioParam automatizables: el
 * patch completo viaja por `patch`, un cambio puntual por `param`. `note` no
 * es un parámetro del patch — es el disparo discreto que la mensajería
 * reemplaza en vez de exponerlo como grafo nativo (RT-1) — pero comparte el
 * mismo canal porque un AudioParam nunca fue una opción para eventos de nota.
 */
export type HostToWorkletMessage =
  | { type: 'patch'; patch: Patch }
  | { type: 'param'; path: string; value: PatchParamValue }
  // `atFrame` es un índice de muestra ABSOLUTO en el reloj compartido del
  // `AudioContext` (`currentTime * sampleRate`), no un offset relativo al
  // bloque: el hilo principal no sabe en qué bloque va a caer este mensaje
  // cuando lo manda (RF-22). El worklet, que sí conoce el bloque que está
  // por procesar (`currentFrame`), resuelve el offset relativo recién en
  // `FmWorkletCore.process`.
  | { type: 'note'; on: boolean; note: number; velocity: number; atFrame?: number };

/**
 * Mensajería worklet → host. Sólo mediciones (AD-19): el patch nunca vuelve
 * al hilo principal por acá. El bloque de audio en sí sale por el grafo nativo
 * de Web Audio (`outputs`), no por el port.
 */
export interface WorkletMetricsMessage {
  type: 'metrics';
  activeVoices: number;
  blocksProcessed: number;
}

export type WorkletToHostMessage = WorkletMetricsMessage;
