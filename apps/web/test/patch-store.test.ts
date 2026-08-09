import { createDefaultPatch, type Patch } from '@fm/core';
import { describe, expect, it } from 'vitest';
import { createPatchStore, type PatchSink } from '../src/lib/patch-store';

function get<T>(store: { subscribe: (run: (value: T) => void) => () => void }): T {
  let value!: T;
  const unsubscribe = store.subscribe((v) => (value = v));
  unsubscribe();
  return value;
}

function fakeSink(): PatchSink & {
  patches: Patch[];
  params: { path: string; value: number | string | boolean }[];
} {
  const patches: Patch[] = [];
  const params: { path: string; value: number | string | boolean }[] = [];
  return {
    patches,
    params,
    setPatch(patch) {
      patches.push(patch);
    },
    setParam(path, value) {
      params.push({ path, value });
    }
  };
}

describe('createPatchStore', () => {
  it('arranca con la voz de inicialización por defecto', () => {
    const store = createPatchStore();
    expect(store.current).toEqual(createDefaultPatch());
    expect(get(store)).toEqual(createDefaultPatch());
  });

  it('acepta un patch inicial explícito', () => {
    const patch = createDefaultPatch();
    patch.name = 'OTRO';
    const store = createPatchStore(patch);
    expect(store.current.name).toBe('OTRO');
  });

  it('setParam ajusta una hoja y lo refleja en current y en subscribe', () => {
    const store = createPatchStore();

    const ok = store.setParam('operators.0.outputLevel', 42);

    expect(ok).toBe(true);
    expect(store.current.operators[0].outputLevel).toBe(42);
    expect(get(store).operators[0].outputLevel).toBe(42);
  });

  it('setParam nunca muta el patch previo (única representación autoritativa, RF-30)', () => {
    const store = createPatchStore();
    const before = store.current;

    store.setParam('operators.0.outputLevel', 42);

    expect(before.operators[0].outputLevel).not.toBe(42);
  });

  it('setParam con un path que no resuelve a una hoja numérica rechaza y no cambia nada', () => {
    const store = createPatchStore();
    const before = store.current;

    const ok = store.setParam('operators.0.envelope', 42);

    expect(ok).toBe(false);
    expect(store.current).toBe(before);
  });

  it('setParam ajusta una hoja de texto (mode/curva) como la numérica', () => {
    const store = createPatchStore();

    const ok = store.setParam('operators.0.mode', 'fixed');

    expect(ok).toBe(true);
    expect(store.current.operators[0].mode).toBe('fixed');
  });

  it('setParam ajusta una hoja booleana (enabled)', () => {
    const store = createPatchStore();

    const ok = store.setParam('operators.0.enabled', false);

    expect(ok).toBe(true);
    expect(store.current.operators[0].enabled).toBe(false);
  });

  it('setParam rechaza un valor de tipo distinto al de la hoja existente', () => {
    const store = createPatchStore();
    const before = store.current;

    expect(store.setParam('operators.0.outputLevel', 'no numérico' as unknown as number)).toBe(
      false
    );
    expect(store.setParam('operators.0.mode', 42 as unknown as string)).toBe(false);
    expect(store.setParam('operators.0.enabled', 'true' as unknown as boolean)).toBe(false);
    expect(store.current).toBe(before);
  });

  it('setParam rechaza un valor del tipo correcto pero fuera de esquema (§4.1, RF-30)', () => {
    const store = createPatchStore();
    const sink = fakeSink();
    store.attach(sink);
    const before = store.current;

    // `coarse` es 0..31: 999 tiene el tipo correcto (number) y pasa el
    // chequeo de hoja, pero violaría el esquema. Sin este rechazo el store
    // quedaría con un valor que el motor (que sí valida, `worklet-core.ts`)
    // descartaría — la interfaz mostraría algo que el audio nunca aplicó.
    expect(store.setParam('operators.0.coarse', 999)).toBe(false);
    // `mode` es un string, pero sólo 'ratio'|'fixed' son válidos.
    expect(store.setParam('operators.0.mode', 'square')).toBe(false);

    expect(store.current).toBe(before);
    expect(sink.params).toEqual([]);
  });

  it('load reemplaza el patch completo cuando es válido', () => {
    const store = createPatchStore();
    const next = createDefaultPatch();
    next.name = 'NUEVO';
    next.algorithm = 5;

    const ok = store.load(next);

    expect(ok).toBe(true);
    expect(store.current).toEqual(next);
  });

  it('load rechaza un patch que no satisface el esquema y no cambia nada', () => {
    const store = createPatchStore();
    const before = store.current;
    const invalid = { ...createDefaultPatch(), algorithm: 99 };

    const ok = store.load(invalid as Patch);

    expect(ok).toBe(false);
    expect(store.current).toBe(before);
  });

  it('createPatchStore con un initial que no satisface el esquema lanza (no hay current previo al que volver)', () => {
    const invalid = { ...createDefaultPatch(), algorithm: 99 };

    expect(() => createPatchStore(invalid as Patch)).toThrow();
  });

  it('load clona: mutar el objeto original después de cargarlo no afecta al store (RF-30)', () => {
    const store = createPatchStore();
    const next = createDefaultPatch();
    store.load(next);

    next.algorithm = 30;

    expect(store.current.algorithm).not.toBe(30);
  });

  it('current está congelado: mutarlo directamente no cambia el estado del store', () => {
    const store = createPatchStore();

    expect(() => {
      store.current.algorithm = 30;
    }).toThrow();
    expect(store.current.algorithm).toBe(1);

    expect(() => {
      store.current.operators[0].outputLevel = 5;
    }).toThrow();
  });

  it('reentrada: un subscriber que edita durante la notificación no revierte su propio cambio en el sink', () => {
    const store = createPatchStore();
    const sink = fakeSink();
    store.attach(sink);
    sink.patches.length = 0;
    sink.params.length = 0;

    let reentered = false;
    const unsubscribe = store.subscribe((patch) => {
      if (!reentered && patch.operators[0].outputLevel === 10) {
        reentered = true;
        store.setParam('operators.0.outputLevel', 20);
      }
    });

    store.setParam('operators.0.outputLevel', 10);
    unsubscribe();

    expect(store.current.operators[0].outputLevel).toBe(20);
    expect(sink.params.at(-1)).toEqual({ path: 'operators.0.outputLevel', value: 20 });
  });

  it('attach manda el patch vigente completo al sink de inmediato', () => {
    const store = createPatchStore();
    const sink = fakeSink();

    store.attach(sink);

    expect(sink.patches).toEqual([store.current]);
    expect(sink.params).toEqual([]);
  });

  it('setParam después de attach reenvía sólo el param al sink, no el patch completo', () => {
    const store = createPatchStore();
    const sink = fakeSink();
    store.attach(sink);

    store.setParam('operators.0.outputLevel', 7);

    expect(sink.params).toEqual([{ path: 'operators.0.outputLevel', value: 7 }]);
    expect(sink.patches).toHaveLength(1); // sólo el envío inicial de attach()
  });

  it('load después de attach reenvía el patch completo al sink, además del envío inicial', () => {
    const store = createPatchStore();
    const sink = fakeSink();
    store.attach(sink);

    const next = createDefaultPatch();
    next.name = 'NUEVO';
    store.load(next);

    expect(sink.patches).toHaveLength(2);
    expect(sink.patches[1]).toEqual(next);
  });

  it('un setParam rechazado no le manda nada al sink', () => {
    const store = createPatchStore();
    const sink = fakeSink();
    store.attach(sink);
    sink.params.length = 0;
    sink.patches.length = 0;

    const ok = store.setParam('operators.0.envelope', 1);

    expect(ok).toBe(false);
    expect(sink.params).toEqual([]);
    expect(sink.patches).toEqual([]);
  });

  it('attach(null) desconecta: ediciones posteriores no le mandan nada a un sink viejo', () => {
    const store = createPatchStore();
    const sink = fakeSink();
    store.attach(sink);
    store.attach(null);

    store.setParam('operators.0.outputLevel', 7);

    expect(sink.params).toEqual([]);
  });
});
