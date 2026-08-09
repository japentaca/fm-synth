import { describe, expect, it, vi } from 'vitest';
import { NoteRouter, type NoteRouterHost, type NoteRouterPreview } from '../../src/lib/audio/note-router';

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function fakePreview(overrides?: Partial<NoteRouterPreview['context']>): {
  preview: NoteRouterPreview;
  noteOn: ReturnType<typeof vi.fn>;
  noteOff: ReturnType<typeof vi.fn>;
} {
  const noteOn = vi.fn();
  const noteOff = vi.fn();
  const preview: NoteRouterPreview = {
    context: {
      currentTime: 1.5,
      sampleRate: 48_000,
      state: 'running',
      resume: vi.fn().mockResolvedValue(undefined),
      ...overrides
    },
    node: { noteOn, noteOff }
  };
  return { preview, noteOn, noteOff };
}

describe('NoteRouter', () => {
  it('la primera fuente en apretar manda noteOn; la última en soltar manda noteOff', async () => {
    const { preview, noteOn, noteOff } = fakePreview();
    const host: NoteRouterHost = {
      ensurePreview: vi.fn().mockResolvedValue(preview),
      getActivePreview: () => preview
    };
    const router = new NoteRouter(host);

    await router.playNote(60, 100);
    expect(noteOn).toHaveBeenCalledTimes(1);
    expect(noteOn).toHaveBeenCalledWith(60, 100, Math.round(1.5 * 48_000));

    router.stopNote(60);
    expect(noteOff).toHaveBeenCalledTimes(1);
    expect(noteOff).toHaveBeenCalledWith(60, Math.round(1.5 * 48_000));
  });

  it('dos fuentes sosteniendo la misma nota: sólo la primera dispara noteOn, sólo la última dispara noteOff', async () => {
    const { preview, noteOn, noteOff } = fakePreview();
    const host: NoteRouterHost = {
      ensurePreview: vi.fn().mockResolvedValue(preview),
      getActivePreview: () => preview
    };
    const router = new NoteRouter(host);

    await router.playNote(60, 100); // fuente A
    await router.playNote(60, 110); // fuente B — misma nota, ya sostenida
    expect(noteOn).toHaveBeenCalledTimes(1);

    router.stopNote(60); // suelta A: B la sigue sosteniendo
    expect(noteOff).not.toHaveBeenCalled();

    router.stopNote(60); // suelta B: última fuente
    expect(noteOff).toHaveBeenCalledTimes(1);
  });

  it('soltar y volver a apretar mientras ensurePreview() sigue pendiente: gana la velocidad de la pulsación vigente, no la vieja', async () => {
    const { preview, noteOn, noteOff } = fakePreview();
    const pending = deferred<NoteRouterPreview | null>();
    const host: NoteRouterHost = {
      ensurePreview: vi.fn().mockReturnValue(pending.promise),
      getActivePreview: () => null // preview aún no asentado en el host mientras se espera
    };
    const router = new NoteRouter(host);

    const firstAttempt = router.playNote(60, 40); // velocidad vieja, queda esperando ensurePreview()
    router.stopNote(60); // se suelta antes de que la promesa resuelva: no hay nada que apagar todavía
    expect(noteOff).not.toHaveBeenCalled();

    const secondAttempt = router.playNote(60, 90); // re-apretada con velocidad nueva, misma espera

    pending.resolve(preview); // ambos intentos resuelven la MISMA promesa memoizada
    await Promise.all([firstAttempt, secondAttempt]);

    // Sólo un noteOn, con la velocidad de la pulsación que sigue sostenida —
    // nunca la de la que ya se soltó mientras el primer intento esperaba.
    expect(noteOn).toHaveBeenCalledTimes(1);
    expect(noteOn).toHaveBeenCalledWith(60, 90, expect.any(Number));
  });

  it('soltar mientras el primer intento espera y NO volver a apretar: no manda ni noteOn ni noteOff', async () => {
    const { preview, noteOn, noteOff } = fakePreview();
    const pending = deferred<NoteRouterPreview | null>();
    const host: NoteRouterHost = {
      ensurePreview: vi.fn().mockReturnValue(pending.promise),
      getActivePreview: () => null
    };
    const router = new NoteRouter(host);

    const attempt = router.playNote(60, 100);
    router.stopNote(60);

    pending.resolve(preview);
    await attempt;

    expect(noteOn).not.toHaveBeenCalled();
    expect(noteOff).not.toHaveBeenCalled();
  });

  it('revalida la generación también después de resume(), no sólo después de ensurePreview()', async () => {
    const resumePending = deferred<void>();
    const { preview, noteOn } = fakePreview({ state: 'suspended', resume: () => resumePending.promise });
    const host: NoteRouterHost = {
      ensurePreview: vi.fn().mockResolvedValue(preview),
      getActivePreview: () => preview
    };
    const router = new NoteRouter(host);

    const attempt = router.playNote(60, 40); // llega hasta el await de resume()
    await Promise.resolve(); // deja que ensurePreview() resuelva y arranque resume()

    router.stopNote(60); // se suelta mientras resume() sigue pendiente: nada que apagar
    const secondAttempt = router.playNote(60, 90); // re-apretada, misma espera de resume()

    resumePending.resolve();
    await Promise.all([attempt, secondAttempt]);

    expect(noteOn).toHaveBeenCalledTimes(1);
    expect(noteOn).toHaveBeenCalledWith(60, 90, expect.any(Number));
  });

  it('ensurePreview() que resuelve null (fallo de inicialización de audio) no deja estado atascado', async () => {
    const host: NoteRouterHost = {
      ensurePreview: vi.fn().mockResolvedValue(null),
      getActivePreview: () => null
    };
    const router = new NoteRouter(host);

    await router.playNote(60, 100);
    // No debe lanzar ni dejar la nota "atascada" para una pulsación futura.
    expect(() => router.stopNote(60)).not.toThrow();
  });

  it('clear() no manda noteOff (el nodo ya se está cerrando)', async () => {
    const { preview, noteOn, noteOff } = fakePreview();
    const host: NoteRouterHost = {
      ensurePreview: vi.fn().mockResolvedValue(preview),
      getActivePreview: () => preview
    };
    const router = new NoteRouter(host);

    await router.playNote(60, 100);
    expect(noteOn).toHaveBeenCalledTimes(1);

    router.clear();
    expect(noteOff).not.toHaveBeenCalled();

    // Después de clear(), sostener la nota de nuevo se trata como una
    // primera pulsación fresca (sin arrastrar el conteo previo).
    await router.playNote(60, 70);
    expect(noteOn).toHaveBeenCalledTimes(2);
  });
});
