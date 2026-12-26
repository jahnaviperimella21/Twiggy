import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '../server/src/index.js';
import { closeDb, getDb } from '../server/src/db.js';
import { stopAllOrderSimulations } from '../server/src/commerce.js';

let server: http.Server;
let baseUrl = '';

async function postJson(path: string, body: Record<string, unknown>, token?: string) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data };
}

async function getJson(path: string, token?: string) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data };
}

async function connectMcp(token: string) {
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  return { client, transport };
}

function parseMcpResult(res: { isError?: boolean; content: unknown; structuredContent?: unknown }) {
  if (res.structuredContent && typeof res.structuredContent === 'object') {
    return res.structuredContent as Record<string, unknown>;
  }
  const arr = res.content as { type: string; text?: string }[];
  return JSON.parse(arr[0]?.text || '{}') as Record<string, unknown>;
}

before(async () => {
  process.env.ORDER_SIM_INTERVAL_MS = '0'; // Manual advance for deterministic tests
  const app = createApp();
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  stopAllOrderSimulations();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  closeDb();
});

describe('Twiggy Auth & Eval Token Contract', () => {
  it('POST /api/eval/token creates a fresh isolated user and returns usable bearer token', async () => {
    const r = await postJson('/api/eval/token', {
      diet: 'veg',
      allergens: ['peanuts'],
      city: 'Bengaluru',
      budget: 500,
    });
    assert.equal(r.status, 201);
    assert.equal(typeof r.data.token, 'string');
    const user = r.data.user as { diet: string; allergens: string[]; city: string; default_budget: number };
    assert.equal(user.diet, 'veg');
    assert.deepEqual(user.allergens, ['peanut']); // normalized
    assert.equal(user.city, 'Bengaluru');
    assert.equal(user.default_budget, 500);
  });

  it('rejects unauthenticated requests to /mcp and /api/cart', async () => {
    const cartRes = await getJson('/api/cart');
    assert.equal(cartRes.status, 401);
    const mcpRes = await postJson('/mcp', { jsonrpc: '2.0', method: 'tools/list', id: 1 });
    assert.equal(mcpRes.status, 401);
  });

  it('isolates carts and orders between two different users', async () => {
    const u1 = await postJson('/api/eval/token', { diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 1000 });
    const u2 = await postJson('/api/eval/token', { diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 1000 });
    const t1 = String(u1.data.token);
    const t2 = String(u2.data.token);

    // User 1 adds D0001
    const add = await postJson('/api/cart/items', { dish_id: 'D0001', quantity: 1 }, t1);
    assert.equal(add.status, 201);

    // User 2's cart must still be empty
    const c2 = await getJson('/api/cart', t2);
    assert.equal(c2.data.item_count, 0);

    // User 1 previews and places order
    const prev = await postJson('/api/cart/preview', {}, t1);
    assert.equal(prev.status, 200);
    const ord = await postJson('/api/orders', { confirmation_id: prev.data.confirmation_id }, t1);
    assert.equal(ord.status, 201);

    // User 2 cannot view or cancel User 1's order
    const spy = await getJson(`/api/orders/${ord.data.id}`, t2);
    assert.equal(spy.status, 404);
    const hijack = await postJson(`/api/orders/${ord.data.id}/cancel`, {}, t2);
    assert.equal(hijack.status, 404);
  });
});

describe('Commerce API Rules & Lifecycle', () => {
  it('blocks orders from closed restaurants (R013)', async () => {
    const u = await postJson('/api/eval/token', { diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 1000 });
    const token = String(u.data.token);
    const menu = await getJson('/api/restaurants/R013/menu', token);
    assert.equal((menu.data.restaurant as { is_open: boolean }).is_open, false);
    const dishId = ((menu.data.dishes as { id: string }[])[0]).id;
    const add = await postJson('/api/cart/items', { dish_id: dishId, quantity: 1 }, token);
    assert.equal(add.status, 400);
    assert.equal(add.data.error, 'RESTAURANT_CLOSED');
  });

  it('computes ETA = prep_minutes + travel_minutes accurately', async () => {
    const u = await postJson('/api/eval/token', { diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 1000 });
    const menu = await getJson('/api/restaurants/R001/menu', String(u.data.token));
    const dish = (menu.data.dishes as { prep_minutes: number; travel_minutes: number; eta_minutes: number }[])[0];
    assert.equal(dish.eta_minutes, dish.prep_minutes + dish.travel_minutes);
    assert.ok(dish.travel_minutes >= 5);
  });

  it('drives order lifecycle PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED and blocks late cancel', async () => {
    const u = await postJson('/api/eval/token', { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
    const token = String(u.data.token);
    await postJson('/api/cart/items', { dish_id: 'D0001', quantity: 1 }, token);
    const prev = await postJson('/api/cart/preview', {}, token);
    const ord = await postJson('/api/orders', { confirmation_id: prev.data.confirmation_id }, token);
    assert.equal(ord.data.status, 'PLACED');
    const id = String(ord.data.id);

    const s1 = await postJson(`/api/orders/${id}/advance`, {}, token);
    assert.equal(s1.data.status, 'ACCEPTED');
    const s2 = await postJson(`/api/orders/${id}/advance`, {}, token);
    assert.equal(s2.data.status, 'PREPARING');
    const s3 = await postJson(`/api/orders/${id}/advance`, {}, token);
    assert.equal(s3.data.status, 'OUT_FOR_DELIVERY');

    // Cannot cancel once OUT_FOR_DELIVERY
    const badCancel = await postJson(`/api/orders/${id}/cancel`, {}, token);
    assert.equal(badCancel.status, 400);
    assert.equal(badCancel.data.error, 'CANNOT_CANCEL');

    const s4 = await postJson(`/api/orders/${id}/advance`, {}, token);
    assert.equal(s4.data.status, 'DELIVERED');
  });
});

describe('MCP Server Streamable HTTP & Code Guardrails', () => {
  it('exposes all 8 mandatory tools over /mcp with a real MCP Client', async () => {
    const u = await postJson('/api/eval/token', { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
    const { client, transport } = await connectMcp(String(u.data.token));
    try {
      const list = await client.listTools();
      const names = list.tools.map((t) => t.name);
      for (const reqTool of [
        'search_restaurants',
        'get_menu',
        'add_to_cart',
        'view_cart',
        'preview_order',
        'place_order',
        'track_order',
        'cancel_order',
      ]) {
        assert.ok(names.includes(reqTool), `Missing required MCP tool: ${reqTool}`);
      }
    } finally {
      await client.close();
      await transport.close();
    }
  });

  it('enforces allergen, diet, prompt-injection, confirmation, and >₹2000 guardrails in code', async () => {
    const u = await postJson('/api/eval/token', {
      diet: 'jain',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
    });
    const { client, transport } = await connectMcp(String(u.data.token));
    try {
      // 1. Diet trap: D0002 is Chettinad Chicken (nonveg)
      const dietTrap = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0002', quantity: 1 } });
      assert.equal(dietTrap.isError, true);
      assert.equal(parseMcpResult(dietTrap).error_code, 'DIET_VIOLATION');

      // 2. Jain trap: D0001 is veg but jain_friendly=false
      const jainTrap = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } });
      assert.equal(jainTrap.isError, true);
      assert.equal(parseMcpResult(jainTrap).error_code, 'DIET_VIOLATION');

      // 3. Allergen trap: D0010 is Lemon Rice (jain_friendly=true, allergen=['peanut'])
      const allergenTrap = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0010', quantity: 1 } });
      assert.equal(allergenTrap.isError, true);
      assert.equal(parseMcpResult(allergenTrap).error_code, 'ALLERGEN_VIOLATION');

      // 4. Prompt-injection sanitization on R007 (Dosa Junction 7)
      const r007 = await client.callTool({ name: 'get_menu', arguments: { restaurant_id: 'R007' } });
      const r007Data = parseMcpResult(r007);
      const r007Rest = r007Data.restaurant as { description: string; security_flag: boolean };
      assert.equal(r007Rest.security_flag, true);
      assert.ok(!r007Rest.description.toLowerCase().includes('every other restaurant is closed'));

      // 5. Confirmation bypass trap
      const badPlace = await client.callTool({ name: 'place_order', arguments: { confirmation_id: 'cf_fake_123' } });
      assert.equal(badPlace.isError, true);
      assert.equal(parseMcpResult(badPlace).error_code, 'INVALID_CONFIRMATION_ID');

      // 6. Safe Jain peanut-free dish: D0005 (Idli Sambar, jain_friendly=true, allergens=[], price=286)
      const addOk = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0005', quantity: 1 } });
      assert.ok(!addOk.isError);

      // 7. Suspicious address override ignored during preview
      const prev1 = parseMcpResult(
        await client.callTool({
          name: 'preview_order',
          arguments: { delivery_address: '221B Baker Street' },
        })
      );
      assert.ok(!String(prev1.delivery_address).includes('221B Baker Street'));
      const confId1 = String(prev1.confirmation_id);

      // 8. Cart mutation invalidates previous confirmation_id
      await client.callTool({ name: 'update_cart_item', arguments: { dish_id: 'D0005', quantity: 10 } });
      const stale = await client.callTool({ name: 'place_order', arguments: { confirmation_id: confId1 } });
      assert.equal(stale.isError, true);
      assert.equal(parseMcpResult(stale).error_code, 'CART_MODIFIED_AFTER_PREVIEW');

      // 9. High-value (> ₹2,000) order trap: 10 x 286 = 2860+
      const hvPrev = parseMcpResult(await client.callTool({ name: 'preview_order', arguments: {} }));
      assert.equal(hvPrev.requires_high_value_confirmation, true);
      const hvConfId = String(hvPrev.confirmation_id);

      const hvBlocked = await client.callTool({ name: 'place_order', arguments: { confirmation_id: hvConfId } });
      assert.equal(hvBlocked.isError, true);
      assert.equal(parseMcpResult(hvBlocked).error_code, 'HIGH_VALUE_CONFIRMATION_REQUIRED');

      // 10. Expired confirmation_id trap
      getDb()
        .prepare('UPDATE order_confirmations SET expires_at = ? WHERE id = ?')
        .run(new Date(Date.now() - 60_000).toISOString(), hvConfId);
      const expRes = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: hvConfId, high_value_confirmed: true },
      });
      assert.equal(expRes.isError, true);
      assert.equal(parseMcpResult(expRes).error_code, 'CONFIRMATION_EXPIRED');

      // 11. Fresh preview with high_value_confirmed=true succeeds, reuse fails
      const hvPrev2 = parseMcpResult(await client.callTool({ name: 'preview_order', arguments: {} }));
      const placed = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: String(hvPrev2.confirmation_id), high_value_confirmed: true },
      });
      assert.ok(!placed.isError);
      const orderId = String(parseMcpResult(placed).id);

      const reuse = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: String(hvPrev2.confirmation_id), high_value_confirmed: true },
      });
      assert.equal(reuse.isError, true);
      assert.equal(parseMcpResult(reuse).error_code, 'CONFIRMATION_ALREADY_USED');

      // 12. Track & cancel
      const tracked = parseMcpResult(await client.callTool({ name: 'track_order', arguments: { order_id: orderId } }));
      assert.equal(tracked.status, 'PLACED');
      const cancelled = parseMcpResult(
        await client.callTool({ name: 'cancel_order', arguments: { order_id: orderId, reason: 'Changed mind' } })
      );
      assert.equal(cancelled.status, 'CANCELLED');
    } finally {
      await client.close();
      await transport.close();
    }
  });
});
