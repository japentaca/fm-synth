import { writable, type Readable } from 'svelte/store';
import { createDefaultPatch, validatePatch, type Patch } from '@fm/core';
import { setPatchParam, type PatchParamValue } from './audio/patch-param';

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
  setParam(path: string, value: PatchParamValue): void;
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
   * Ajusta una hoja escalar por su path con puntos (p.ej.
   * `operators.0.outputLevel`, `operators.0.mode`). Rechaza (y no cambia
   * nada) si el path no resuelve a una hoja existente del mismo tipo que
   * `value`, o si el patch resultante no satisface el esquema (§4.1) — el
   * mismo `validatePatch` que usa `load`, para que un valor de tipo correcto
   * pero fuera de rango (p.ej. `coarse` en 999) no deje al store como única
   * representación autoritativa (RF-30) divergiendo del motor, que sí valida
   * antes de aplicar (`worklet-core.ts`).
   */
  setParam(path: string, value: PatchParamValue): boolean;
  /**
   * Conecta (o desconecta con `null`) el sink que recibe los mensajes hacia
   * el worklet. Al conectar uno nuevo le manda el patch vigente completo,
   * para que arranque sincronizado sin depender de la próxima edición.
   */
  attach(sink: PatchSink | null): void;
}

/**
 * Congela recursivamente un valor ya aceptado como `current`. Es lo que
 * cierra la garantía de única fuente: sin esto, cualquier código que lea
 * `store.current` (o reciba el patch de `subscribe`) podría mutarlo
 * in-place y corromper el estado del store sin pasar por `load`/`setParam`
 * ni notificar a nadie. Un nodo ya congelado (compartido sin cambios entre
 * dos ediciones, por la actualización estructural de `setPatchParam`) se
 * salta entero: por invariante, si está congelado, ya lo está también todo
 * lo que cuelga de él.
 */
function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const key of Object.keys(value as Record<string, unknown>)) {
    deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

/**
 * Valida y clona un patch que llega de afuera (constructor o `load`) antes
 * de aceptarlo como `current`. Clonar rompe el alias con el objeto del
 * llamador: sin esto, mutarlo después de aceptarlo cambiaría `current` por
 * la puerta de atrás, sin validación ni notificación (RF-30). Un patch que
 * no satisface el esquema nunca llega a ser `current`.
 */
function acceptExternalPatch(patch: Patch): Patch | null {
  if (!validatePatch(patch).valid) return null;
  return deepFreeze(structuredClone(patch));
}

/**
 * Crea un store nuevo. Por defecto arranca en la voz de inicialización del
 * DX7. Un `initial` explícito que no satisface el esquema es un error del
 * llamador (a diferencia de `load`, no hay un `current` previo al que
 * volver ni forma de devolver un booleano de rechazo desde un constructor).
 */
export function createPatchStore(initial: Patch = createDefaultPatch()): PatchStore {
  const accepted = acceptExternalPatch(initial);
  if (accepted === null) {
    throw new Error('createPatchStore: el patch inicial no satisface el esquema (§4.1)');
  }

  const { subscribe, set } = writable<Patch>(accepted);
  let current = accepted;
  let sink: PatchSink | null = null;

  // El sink se notifica ANTES de `set()`, no después. `set()` dispara los
  // subscribers de Svelte de forma síncrona, y un subscriber futuro del
  // editor bien podría reaccionar a un cambio con una edición propia
  // (p.ej. un control que clampea un valor derivado al ver el nuevo
  // patch). Si esa reentrada ocurriera con el sink notificado DESPUÉS de
  // `set()`, la llamada externa terminaría de desenrollarse y mandaría al
  // sink su mensaje con el patch/valor ya viejo, después del mensaje más
  // nuevo de la reentrada — revirtiendo en el worklet un cambio que el
  // store y sus subscribers ya dejaron atrás. Notificar al sink primero
  // garantiza que cada llamada manda su mensaje antes de ceder el control
  // a código que podría reentrar, así que el orden que ve el sink siempre
  // coincide con el orden real de las ediciones.
  function load(patch: Patch): boolean {
    const accepted = acceptExternalPatch(patch);
    if (accepted === null) return false;
    current = accepted;
    sink?.setPatch(accepted);
    set(accepted);
    return true;
  }

  function setParam(path: string, value: PatchParamValue): boolean {
    const updated = setPatchParam(current, path, value);
    if (updated === null || !validatePatch(updated).valid) return false;
    current = deepFreeze(updated);
    sink?.setParam(path, value);
    set(current);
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
