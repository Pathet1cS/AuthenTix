import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, apiRequest, buildUrl } from './client.ts';

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('buildUrl drops empty query values', () => {
  assert.equal(
    buildUrl('http://api', '/api/events', { page: 2, search: '', status: undefined, limit: null }),
    'http://api/api/events?page=2',
  );
  assert.equal(buildUrl('http://api', '/health'), 'http://api/health');
});

test('apiRequest returns data and sends bearer token + JSON body', async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const fetchFn = (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return jsonResponse(201, { success: true, data: { tokenId: '7' } });
  }) as unknown as typeof fetch;

  const data = await apiRequest<{ tokenId: string }>('/api/tickets/purchase', {
    method: 'POST',
    token: 'jwt',
    body: { eventId: 'e1' },
    fetchFn,
    baseUrl: 'http://api',
  });

  assert.deepEqual(data, { tokenId: '7' });
  assert.equal(seen!.url, 'http://api/api/tickets/purchase');
  const headers = seen!.init.headers as Record<string, string>;
  assert.equal(headers.Authorization, 'Bearer jwt');
  assert.equal(headers['Content-Type'], 'application/json');
  assert.equal(seen!.init.body, JSON.stringify({ eventId: 'e1' }));
});

test('apiRequest leaves Content-Type to the browser for FormData', async () => {
  let headers: Record<string, string> = {};
  const fetchFn = (async (_url: string, init: RequestInit) => {
    headers = init.headers as Record<string, string>;
    return jsonResponse(201, { success: true, data: {} });
  }) as unknown as typeof fetch;
  const form = new FormData();
  form.set('name', 'x');
  await apiRequest('/api/events', { method: 'POST', body: form, fetchFn, baseUrl: 'http://api' });
  assert.equal(headers['Content-Type'], undefined);
});

test('apiRequest surfaces string and rate-limiter error shapes', async () => {
  const appError = (async () => jsonResponse(400, { success: false, error: 'Event is sold out' })) as unknown as typeof fetch;
  await assert.rejects(apiRequest('/x', { fetchFn: appError, baseUrl: 'http://api' }), (err: unknown) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.message, 'Event is sold out');
    assert.equal(err.status, 400);
    return true;
  });

  const limited = (async () =>
    jsonResponse(429, { success: false, error: { message: 'Too many requests' } })) as unknown as typeof fetch;
  await assert.rejects(apiRequest('/x', { fetchFn: limited, baseUrl: 'http://api' }), /Too many requests/);

  const html = (async () => new Response('<html>', { status: 502 })) as unknown as typeof fetch;
  await assert.rejects(apiRequest('/x', { fetchFn: html, baseUrl: 'http://api' }), /HTTP 502/);
});

test('apiRequest reports an unreachable server', async () => {
  const down = (async () => {
    throw new TypeError('fetch failed');
  }) as unknown as typeof fetch;
  await assert.rejects(apiRequest('/x', { fetchFn: down, baseUrl: 'http://api' }), (err: unknown) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, 0);
    assert.match(err.message, /Cannot reach/);
    return true;
  });
});
