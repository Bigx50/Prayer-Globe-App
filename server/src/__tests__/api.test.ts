import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../index.js';

function startTestServer(jpApiKey = '') {
  const { app, db } = createApp(':memory:', jpApiKey);
  const server = http.createServer(app);
  return new Promise<{ baseUrl: string; close: () => Promise<void> }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise<void>((res) => {
            server.close(() => {
              db.close();
              res();
            });
          }),
      });
    });
  });
}

test('REST API bootstrap, prayer recording, and 5s per-city cooldown work end-to-end', async () => {
  const srv = await startTestServer('');
  try {
    const healthRes = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { ok: boolean };
    assert.equal(health.ok, true);

    const bootRes = await fetch(`${srv.baseUrl}/api/bootstrap`);
    assert.equal(bootRes.status, 200);
    const boot = (await bootRes.json()) as {
      cities: Array<{ id: string; active24hCount: number; glowIntensity: number }>;
      global: { active24hPrayers: number; litCitiesCount: number };
    };
    assert.ok(boot.cities.length >= 200, `Expected 200+ cities, got ${boot.cities.length}`);
    assert.equal(boot.global.active24hPrayers, 0);
    assert.equal(boot.global.litCitiesCount, 0);

    // Record prayer for New Delhi
    const prayRes = await fetch(`${srv.baseUrl}/api/prayers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-client-id': 'test-user-1' },
      body: JSON.stringify({ cityId: 'delhi-ind' }),
    });
    assert.equal(prayRes.status, 201);
    const prayed = (await prayRes.json()) as {
      city: { id: string; active24hCount: number; glowIntensity: number; darkAtMs: number | null };
      global: { active24hPrayers: number; litCitiesCount: number };
    };
    assert.equal(prayed.city.id, 'delhi-ind');
    assert.equal(prayed.city.active24hCount, 1);
    assert.ok(prayed.city.glowIntensity > 0.2);
    assert.ok(prayed.city.darkAtMs !== null);
    assert.equal(prayed.global.active24hPrayers, 1);
    assert.equal(prayed.global.litCitiesCount, 1);

    // Immediate second click on same city from same client hits 429 cooldown
    const cooldownRes = await fetch(`${srv.baseUrl}/api/prayers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-client-id': 'test-user-1' },
      body: JSON.stringify({ cityId: 'delhi-ind' }),
    });
    assert.equal(cooldownRes.status, 429);

    // Same client can immediately pray for a different city
    const otherCityRes = await fetch(`${srv.baseUrl}/api/prayers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-client-id': 'test-user-1' },
      body: JSON.stringify({ cityId: 'tokyo-jpn' }),
    });
    assert.equal(otherCityRes.status, 201);

    // Invalid cityId rejected cleanly
    const badRes = await fetch(`${srv.baseUrl}/api/prayers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cityId: 'atlantis-xyz' }),
    });
    assert.equal(badRes.status, 400);
  } finally {
    await srv.close();
  }
});
