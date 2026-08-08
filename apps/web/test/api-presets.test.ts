import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { createDefaultPatch, type Patch } from '@fm/core';
import { openDatabase, resetDatabaseForTests } from '../src/lib/server/db';
import { GET as listGET, POST } from '../src/routes/api/presets/+server';
import {
  DELETE as itemDELETE,
  GET as itemGET,
  PUT as itemPUT
} from '../src/routes/api/presets/[id]/+server';

let dir: string;
let db: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fm-synth-api-'));
  db = openDatabase(join(dir, `${randomUUID()}.db`));
  resetDatabaseForTests(db);
});

afterEach(() => {
  resetDatabaseForTests(undefined);
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function requestWithBody(body: unknown): Request {
  return new Request('http://localhost/api/presets', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' }
  });
}

function validBody(overrides: Partial<{ name: string; author: string | null; tags: string | null; patch: Patch }> = {}) {
  return {
    name: 'Rhodes Clásico',
    author: 'jntaca',
    tags: 'electrico, calido',
    patch: createDefaultPatch(),
    ...overrides
  };
}

async function createViaApi(overrides: Parameters<typeof validBody>[0] = {}) {
  const response = await POST({ request: requestWithBody(validBody(overrides)) } as never);
  return response;
}

describe('POST /api/presets', () => {
  it('crea el preset y lo devuelve con 201', async () => {
    const response = await createViaApi();
    expect(response.status).toBe(201);

    const body = await response.json();
    expect(body.id).toBeDefined();
    expect(body.name).toBe('Rhodes Clásico');
    expect(body.author).toBe('jntaca');
    expect(body.tags).toBe('electrico, calido');
    expect(body.algorithm).toBe(1);
    expect(body.patch).toEqual(createDefaultPatch());
    expect(body.createdAt).toBe(body.updatedAt);
  });

  it('rechaza y no persiste un patch que no satisface el esquema (§7.7)', async () => {
    const patch = createDefaultPatch();
    (patch as unknown as Record<string, unknown>)['algorithm'] = 99;

    const response = await createViaApi({ patch });
    expect(response.status).toBe(400);

    const body = await response.json();
    expect(body.errors.some((e: string) => e.includes('algorithm'))).toBe(true);

    const listResponse = await listGET({ url: new URL('http://localhost/api/presets') } as never);
    const list = await listResponse.json();
    expect(list).toHaveLength(0);
  });

  it('rechaza un cuerpo sin name', async () => {
    const response = await createViaApi({ name: '' });
    expect(response.status).toBe(400);
  });

  it('rechaza JSON malformado', async () => {
    const request = new Request('http://localhost/api/presets', {
      method: 'POST',
      body: '{not json',
      headers: { 'content-type': 'application/json' }
    });
    const response = await POST({ request } as never);
    expect(response.status).toBe(400);
  });
});

describe('GET /api/presets', () => {
  it('lista los presets creados', async () => {
    await createViaApi({ name: 'Uno' });
    await createViaApi({ name: 'Dos' });

    const response = await listGET({ url: new URL('http://localhost/api/presets') } as never);
    const body = await response.json();
    expect(body).toHaveLength(2);
  });

  it('filtra por algorithm', async () => {
    const otherPatch = { ...createDefaultPatch(), algorithm: 7 };
    await createViaApi({ name: 'Alg1' });
    await createViaApi({ name: 'Alg7', patch: otherPatch });

    const response = await listGET({
      url: new URL('http://localhost/api/presets?algorithm=7')
    } as never);
    const body = await response.json();
    expect(body).toHaveLength(1);
    expect(body[0].name).toBe('Alg7');
  });

  it('rechaza un algorithm no numérico', async () => {
    const response = await listGET({
      url: new URL('http://localhost/api/presets?algorithm=abc')
    } as never);
    expect(response.status).toBe(400);
  });

  it('rechaza un algorithm vacío en vez de tratarlo como 0', async () => {
    const response = await listGET({
      url: new URL('http://localhost/api/presets?algorithm=')
    } as never);
    expect(response.status).toBe(400);
  });

  it('rechaza notación no decimal en algorithm', async () => {
    const response = await listGET({
      url: new URL('http://localhost/api/presets?algorithm=0x10')
    } as never);
    expect(response.status).toBe(400);
  });
});

describe('GET /api/presets/[id]', () => {
  it('devuelve el preset', async () => {
    const created = await (await createViaApi()).json();
    const response = await itemGET({ params: { id: created.id } } as never);
    const body = await response.json();
    expect(body.id).toBe(created.id);
  });

  it('devuelve 404 si no existe', async () => {
    const response = await itemGET({ params: { id: randomUUID() } } as never);
    expect(response.status).toBe(404);
  });
});

describe('PUT /api/presets/[id]', () => {
  it('actualiza el preset y refresca updatedAt', async () => {
    const created = await (await createViaApi()).json();
    await new Promise((resolve) => setTimeout(resolve, 2));

    const request = requestWithBody(validBody({ name: 'Renombrado' }));
    const response = await itemPUT({ params: { id: created.id }, request } as never);
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body.name).toBe('Renombrado');
    expect(body.createdAt).toBe(created.createdAt);
    expect(body.updatedAt).toBeGreaterThan(created.updatedAt);
  });

  it('rechaza y no persiste un patch inválido, dejando el preset intacto', async () => {
    const created = await (await createViaApi()).json();
    const patch = createDefaultPatch();
    (patch as unknown as Record<string, unknown>)['feedback'] = 99;

    const request = requestWithBody(validBody({ name: 'No debería aplicar', patch }));
    const response = await itemPUT({ params: { id: created.id }, request } as never);
    expect(response.status).toBe(400);

    const stillThereResponse = await itemGET({ params: { id: created.id } } as never);
    const stillThere = await stillThereResponse.json();
    expect(stillThere.name).toBe(created.name);
  });

  it('devuelve 404 si el preset no existe', async () => {
    const request = requestWithBody(validBody());
    const response = await itemPUT({ params: { id: randomUUID() }, request } as never);
    expect(response.status).toBe(404);
  });
});

describe('DELETE /api/presets/[id]', () => {
  it('elimina el preset y devuelve 204', async () => {
    const created = await (await createViaApi()).json();
    const response = await itemDELETE({ params: { id: created.id } } as never);
    expect(response.status).toBe(204);

    const getResponse = await itemGET({ params: { id: created.id } } as never);
    expect(getResponse.status).toBe(404);
  });

  it('devuelve 404 si el preset no existe', async () => {
    const response = await itemDELETE({ params: { id: randomUUID() } } as never);
    expect(response.status).toBe(404);
  });
});
