import { writable, type Readable } from 'svelte/store';
import { createDefaultPatch, validatePatch, type Patch } from '@fm/core';
import { setPatchParam } from './audio/patch-param';

/**
 * Lo que necesita el store del otro lado del port — sólo la forma de
 * `FmSynthNode` que le hace falta (`setPatch`/`setParam`), no la clase en sí.
 * Un `AudioWorkletNode` real no existe en Node: acoplar el store a la clase
 * concreta le heredaría esa dependencia de navegador y rompería sus propios
 * tests. El tipado estructural de TS hace que `FmSynthNode` encaje acá sin
 * declarar la interfaz.
 */
export interface PatchSink {
  setPatch(patch: Patch): void;
  setParam(path: string, value: number): void;
}

/**
 * Representación autoritativa única del patch en el hilo principal (RF-30,
 * AD-20). La interfaz lee de `subscribe`; toda edición pasa por `load` o
 * `setParam`, nunca por asignación directa — así ningún componente de
 * control puede guardar su propia copia del valor que edita sin que el
 * store deje de ser la única fuente. Cada edición aceptada además reenvía
 * el mensaje equivalente al `PatchSink` adjunto (el worklet, vía
 * `FmSynthNode`), para que el motor quede sincronizado con lo que la
 * interfaz muestra.
 */
export interface PatchStore extends Readable<Patch> {
  /** Patch vigente, para lecturas puntuales fuera de una suscripción reactiva. */
  readonly current: Patch;
  /**
   * Reemplaza el patch completo. Rechaza (y no cambia nada) si no satisface
   * el esquema (§4.1) — el mismo `validatePatch` que usa el servidor.
   */
  load(patch: Patch): boolean;
  /**
   * Ajusta una hoja numérica por su path con puntos (p.ej.
   * `operators.0.outputLevel`). Rechaza (y no cambia nada) si el path no
   * resuelve a una hoja numérica existente.
   */
  setParam(path: string, value: number): boolean;
  /**
   * Conecta (o desconecta con `null`) el sink que recibe los mensajes hacia
   * el worklet. Al conectar uno nuevo le manda el patch vigente completo,
   * para que arranque sincronizado sin depender de la próxima edición.
   */
  attach(sink: PatchSink | null): void;
}

/** Crea un store nuevo. Por defecto arranca en la voz de inicialización del DX7. */
export function createPatchStore(initial: Patch = createDefaultPatch()): PatchStore {
  const { subscribe, set } = writable<Patch>(initial);
  let current = initial;
  let sink: PatchSink | null = null;

  function load(patch: Patch): boolean {
    if (!validatePatch(patch).valid) return false;
    current = patch;
    set(patch);
    sink?.setPatch(patch);
    return true;
  }

  function setParam(path: string, value: number): boolean {
    const updated = setPatchParam(current, path, value);
    if (updated === null) return false;
    current = updated;
    set(updated);
    sink?.setParam(path, value);
    return true;
  }

  function attach(next: PatchSink | null): void {
    sink = next;
    sink?.setPatch(current);
  }

  return {
    subscribe,
    get current() {
      return current;
    },
    load,
    setParam,
    attach
  };
}
