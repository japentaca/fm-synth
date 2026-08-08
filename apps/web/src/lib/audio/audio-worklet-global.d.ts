/**
 * `lib.dom.d.ts` tipa el `AudioWorkletNode` del hilo principal pero no el
 * ámbito global del `AudioWorkletProcessor` en sí — TypeScript no trae esos
 * tipos de fábrica. Sólo `fm-processor.ts` corre en ese ámbito; el resto de
 * la app sigue en el hilo principal y nunca ve `sampleRate`/`registerProcessor`
 * como globales reales, así que declararlos acá no le miente a ningún otro
 * archivo sobre lo que hay disponible en su propio entorno de ejecución.
 */
declare const sampleRate: number;
declare const currentFrame: number;
declare const currentTime: number;

declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: AudioWorkletNodeOptions);
  abstract process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean;
}

declare function registerProcessor(
  name: string,
  processorCtor: new (options?: AudioWorkletNodeOptions) => AudioWorkletProcessor
): void;
