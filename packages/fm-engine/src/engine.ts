import { createDefaultPatch, type Patch } from '@fm/core';
import {
  createVoice,
  releaseVoice,
  renderVoiceInto,
  startVoice,
  stealVoice,
  tuneVoice,
  type Voice
} from './voice';

/** Cuanto de render de Web Audio: el motor procesa en bloques de este tamaño. */
export const DEFAULT_BLOCK_SIZE = 128;

export const DEFAULT_POLYPHONY = 16;

export interface EngineOptions {
  sampleRate: number;
  /** Voces simultáneas. Configurable (RF-21). */
  polyphony?: number;
  blockSize?: number;
}

export interface EngineMetrics {
  activeVoices: number;
  blocksProcessed: number;
}

/**
 * Superficie del motor. Es todo lo que el anfitrión —el worklet en el navegador,
 * el arnés en Node— puede pedirle. No expone nada del entorno de ejecución: el
 * mismo módulo corre en los dos lados sin adaptadores (RNF-6).
 */
export interface Engine {
  readonly sampleRate: number;
  readonly blockSize: number;
  readonly polyphony: number;

  setPatch(patch: Patch): void;

  /**
   * `frameOffset` ubica el evento dentro del bloque que se está por procesar:
   * los disparos tienen precisión de muestra, no de bloque (RF-22).
   */
  noteOn(note: number, velocity: number, frameOffset?: number): void;
  noteOff(note: number, frameOffset?: number): void;

  /** Escribe exactamente `blockSize` muestras en `output`. */
  process(output: Float32Array): void;

  /**
   * Devuelve siempre la misma instancia, actualizada en el lugar: leer las
   * métricas no reserva memoria (RNF-4).
   */
  metrics(): EngineMetrics;
}

function requirePositiveInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${name} debe ser un entero positivo; se recibió ${value}`);
  }
  return value;
}

/** Un evento de nota en cola. Reservado con el motor, nunca en `noteOn`/`noteOff` (RNF-4). */
interface QueuedEvent {
  isNoteOn: boolean;
  note: number;
  velocity: number;
  frameOffset: number;
}

/**
 * Cuántos eventos de nota puede acumular un bloque antes de procesarse. Generoso
 * respecto de la polifonía: incluso robando cada voz dos veces en el mismo
 * bloque no se agota.
 */
function eventQueueCapacity(polyphony: number): number {
  return Math.max(64, polyphony * 4);
}

/**
 * Construye el motor. Todo lo que el camino de audio toca se reserva acá: una
 * vez construido, `process` no asigna memoria ni depende del recolector de
 * basura (RNF-4).
 */
export function createEngine(options: EngineOptions): Engine {
  const { sampleRate } = options;
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError(`sampleRate debe ser un número positivo; se recibió ${sampleRate}`);
  }

  const blockSize = requirePositiveInteger(options.blockSize ?? DEFAULT_BLOCK_SIZE, 'blockSize');
  const polyphony = requirePositiveInteger(options.polyphony ?? DEFAULT_POLYPHONY, 'polyphony');

  const metrics: EngineMetrics = { activeVoices: 0, blocksProcessed: 0 };

  // Todas las voces existen desde la construcción; note-on sólo las enciende.
  const voices: Voice[] = [];
  for (let i = 0; i < polyphony; i += 1) {
    voices.push(createVoice());
  }

  // Cola de eventos de nota del bloque en curso, con offset de muestra
  // (RF-22). Los slots se reservan una vez y se reescriben en cada uso: la
  // cola en sí no reserva memoria en el camino de audio (RNF-4).
  const eventQueue: QueuedEvent[] = [];
  for (let i = 0; i < eventQueueCapacity(polyphony); i += 1) {
    eventQueue.push({ isNoteOn: false, note: 0, velocity: 0, frameOffset: 0 });
  }
  let pendingEvents = 0;

  let patch: Patch = createDefaultPatch();
  let noteCounter = 0;

  function requireFrameOffset(frameOffset: number): number {
    if (!Number.isInteger(frameOffset) || frameOffset < 0 || frameOffset >= blockSize) {
      throw new RangeError(
        `frameOffset debe ser un entero entre 0 y ${blockSize - 1}; se recibió ${frameOffset}`
      );
    }
    return frameOffset;
  }

  function queueEvent(isNoteOn: boolean, note: number, velocity: number, frameOffset: number): void {
    const offset = requireFrameOffset(frameOffset);

    if (pendingEvents >= eventQueue.length) {
      throw new RangeError(
        `la cola de eventos de nota está llena (${eventQueue.length} por bloque)`
      );
    }

    const slot = eventQueue[pendingEvents];
    slot.isNoteOn = isNoteOn;
    slot.note = note;
    slot.velocity = velocity;
    slot.frameOffset = offset;
    pendingEvents += 1;

    // Inserción ordenada por offset, estable entre iguales: sólo mueve
    // referencias ya reservadas, no crea slots nuevos.
    for (let i = pendingEvents - 1; i > 0 && eventQueue[i].frameOffset < eventQueue[i - 1].frameOffset; i -= 1) {
      const temp = eventQueue[i];
      eventQueue[i] = eventQueue[i - 1];
      eventQueue[i - 1] = temp;
    }
  }

  function triggerNoteOn(note: number, _velocity: number): void {
    // La velocidad entra con la sensibilidad a la pulsación (RF-16): su historia.
    for (const voice of voices) {
      if (voice.active) continue;

      noteCounter += 1;
      startVoice(voice, patch, note, sampleRate, noteCounter);
      return;
    }

    // Sin voces libres: roba primero la más antigua en liberación, y si no hay
    // ninguna, la más antigua sonando (RF-21). Las que ya se están robando no
    // son candidatas: ya tienen una nota pendiente.
    let target: Voice | null = null;
    for (const voice of voices) {
      if (voice.stealing || !voice.releasing) continue;
      if (target === null || voice.startedAt < target.startedAt) target = voice;
    }

    if (target === null) {
      for (const voice of voices) {
        if (voice.stealing) continue;
        if (target === null || voice.startedAt < target.startedAt) target = voice;
      }
    }

    if (target === null) return;

    noteCounter += 1;
    stealVoice(target, patch, sampleRate, note, noteCounter);
  }

  function triggerNoteOff(note: number): void {
    // Soltar la nota no apaga la voz: la deja liberándose. Sigue contando
    // como activa hasta que su envolvente termina (RF-7, RF-9).
    for (const voice of voices) {
      if (voice.active && voice.note === note) {
        releaseVoice(voice, patch, sampleRate);
      }
    }
  }

  function renderSegment(output: Float32Array, start: number, end: number): void {
    for (const voice of voices) {
      if (!voice.active) continue;
      renderVoiceInto(voice, patch, sampleRate, output, start, end);
    }
  }

  return {
    sampleRate,
    blockSize,
    polyphony,

    setPatch(next: Patch): void {
      patch = next;

      // Un cambio de patch reafina lo que ya está sonando: la voz no conserva
      // una copia del patch con la que pueda divergir (RF-30).
      for (const voice of voices) {
        if (voice.active) {
          tuneVoice(voice, patch, sampleRate);
        }
      }
    },

    noteOn(note: number, velocity: number, frameOffset = 0): void {
      queueEvent(true, note, velocity, frameOffset);
    },

    noteOff(note: number, frameOffset = 0): void {
      queueEvent(false, note, 0, frameOffset);
    },

    process(output: Float32Array): void {
      if (output.length !== blockSize) {
        throw new RangeError(
          `el bloque de salida debe tener ${blockSize} muestras; se recibieron ${output.length}`
        );
      }

      output.fill(0);

      // El bloque se parte en cada offset de la cola (RF-22): el tramo previo
      // al evento se renderiza con el estado vigente antes de aplicarlo.
      let cursor = 0;
      for (let i = 0; i < pendingEvents; i += 1) {
        const event = eventQueue[i];

        if (event.frameOffset > cursor) {
          renderSegment(output, cursor, event.frameOffset);
          cursor = event.frameOffset;
        }

        if (event.isNoteOn) {
          triggerNoteOn(event.note, event.velocity);
        } else {
          triggerNoteOff(event.note);
        }
      }
      pendingEvents = 0;

      if (cursor < blockSize) {
        renderSegment(output, cursor, blockSize);
      }

      let active = 0;
      for (const voice of voices) {
        if (voice.active) active += 1;
      }

      metrics.activeVoices = active;
      metrics.blocksProcessed += 1;
    },

    metrics(): EngineMetrics {
      return metrics;
    }
  };
}
