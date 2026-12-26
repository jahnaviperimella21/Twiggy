import { Router, type Response } from 'express';
import { type AuthedRequest, requireAuth } from '../auth.js';
import {
  addGroupOrderItem,
  addToCart,
  advanceOrderStatus,
  cancelOrder,
  clearCart,
  createGroupOrder,
  enrichRestaurant,
  getCart,
  getContextualSuggestions,
  getGroupOrder,
  getMenu,
  getOrderById,
  getRestaurantById,
  importGroupOrderToCart,
  listUserOrders,
  orderEventsBus,
  placeOrder,
  previewOrder,
  searchRestaurants,
  searchSafeDishesGlobal,
  updateCartItemQuantity,
  type OrderRecordView,
} from '../commerce.js';
import { getDb, mapDishRow } from '../db.js';
import { GuardrailError } from '../guardrails.js';

export const commerceRouter = Router();

function sendError(res: Response, err: unknown) {
  if (err instanceof GuardrailError) {
    res.status(err.statusCode).json({ error: err.code, message: err.message, details: err.details });
    return;
  }
  res.status(500).json({
    error: 'INTERNAL_ERROR',
    message: err instanceof Error ? err.message : 'Unexpected server error',
  });
}

function parseBool(v: unknown): boolean | undefined {
  if (v === undefined) return undefined;
  if (v === true || v === 'true' || v === '1') return true;
  if (v === false || v === 'false' || v === '0') return false;
  return undefined;
}

function parseNum(v: unknown): number | undefined {
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

// Restaurants & menus (authenticated so ETA & safety reflect user profile)
commerceRouter.get('/restaurants', requireAuth, (req: AuthedRequest, res) => {
  try {
    const q = req.query;
    const exclude = typeof q.exclude_allergens === 'string' && q.exclude_allergens.trim()
      ? q.exclude_allergens.split(',').map((s) => s.trim())
      : undefined;
    const result = searchRestaurants(
      {
        query: typeof q.query === 'string' ? q.query : undefined,
        city: typeof q.city === 'string' ? q.city : undefined,
        cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
        veg_only: parseBool(q.veg_only),
        jain_only: parseBool(q.jain_only),
        max_price: parseNum(q.max_price),
        min_rating: parseNum(q.min_rating),
        max_eta_minutes: parseNum(q.max_eta_minutes),
        min_spice: parseNum(q.min_spice),
        max_spice: parseNum(q.max_spice),
        exclude_allergens: exclude,
        include_closed: parseBool(q.include_closed) ?? true,
        limit: parseNum(q.limit) ?? 30,
      },
      req.user!
    );
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.get('/restaurants/:id', requireAuth, (req: AuthedRequest, res) => {
  try {
    const rest = getRestaurantById(req.params.id);
    if (!rest) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Restaurant not found.' });
      return;
    }
    res.json({ restaurant: enrichRestaurant(rest, req.user!) });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.get('/restaurants/:id/menu', requireAuth, (req: AuthedRequest, res) => {
  try {
    const q = req.query;
    const result = getMenu(
      {
        restaurant_id: req.params.id,
        query: typeof q.query === 'string' ? q.query : undefined,
        veg_type:
          q.veg_type === 'veg' || q.veg_type === 'egg' || q.veg_type === 'nonveg'
            ? q.veg_type
            : undefined,
        jain_only: parseBool(q.jain_only),
        max_price: parseNum(q.max_price),
        min_spice: parseNum(q.min_spice),
        max_spice: parseNum(q.max_spice),
        only_safe_for_user: parseBool(q.only_safe_for_user),
      },
      req.user!
    );
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.get('/dishes/search', requireAuth, (req: AuthedRequest, res) => {
  try {
    const q = req.query;
    const dishes = searchSafeDishesGlobal(
      {
        query: typeof q.query === 'string' ? q.query : undefined,
        city: typeof q.city === 'string' ? q.city : undefined,
        cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
        max_price: parseNum(q.max_price),
        max_eta_minutes: parseNum(q.max_eta_minutes),
        min_spice: parseNum(q.min_spice),
        max_spice: parseNum(q.max_spice),
        jain_only: parseBool(q.jain_only),
        veg_only: parseBool(q.veg_only),
        limit: parseNum(q.limit) ?? 20,
      },
      req.user!
    );
    res.json({ dishes });
  } catch (err) {
    sendError(res, err);
  }
});

// Cart
commerceRouter.get('/cart', requireAuth, (req: AuthedRequest, res) => {
  res.json(getCart(req.user!));
});

commerceRouter.post('/cart/items', requireAuth, (req: AuthedRequest, res) => {
  try {
    const result = addToCart(req.user!, req.body || {});
    res.status(201).json(result);
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.patch('/cart/items/:dishId', requireAuth, (req: AuthedRequest, res) => {
  try {
    const qty = Number(req.body?.quantity);
    if (!Number.isFinite(qty)) {
      res.status(400).json({ error: 'INVALID_QUANTITY', message: 'Numeric quantity required.' });
      return;
    }
    res.json(updateCartItemQuantity(req.user!, req.params.dishId, qty));
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.delete('/cart/items/:dishId', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(updateCartItemQuantity(req.user!, req.params.dishId, 0));
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.delete('/cart', requireAuth, (req: AuthedRequest, res) => {
  res.json(clearCart(req.user!));
});

commerceRouter.post('/cart/preview', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(previewOrder(req.user!, req.body?.delivery_address));
  } catch (err) {
    sendError(res, err);
  }
});

// Orders
commerceRouter.get('/orders', requireAuth, (req: AuthedRequest, res) => {
  const limit = parseNum(req.query.limit) ?? 20;
  res.json({ orders: listUserOrders(req.user!, limit) });
});

commerceRouter.post('/orders', requireAuth, (req: AuthedRequest, res) => {
  try {
    const order = placeOrder(req.user!, req.body || {});
    res.status(201).json(order);
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.get('/orders/:id', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(getOrderById(req.user!, req.params.id));
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.post('/orders/:id/cancel', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(cancelOrder(req.user!, req.params.id, req.body?.reason));
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.post('/orders/:id/advance', requireAuth, (req: AuthedRequest, res) => {
  try {
    // Ensure ownership first
    getOrderById(req.user!, req.params.id);
    const updated = advanceOrderStatus(req.params.id, req.user!.id);
    res.json(updated || getOrderById(req.user!, req.params.id));
  } catch (err) {
    sendError(res, err);
  }
});

// G3: Live order tracking SSE stream
commerceRouter.get('/orders/:id/stream', requireAuth, (req: AuthedRequest, res) => {
  try {
    const initial = getOrderById(req.user!, req.params.id);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (order: OrderRecordView) => {
      res.write(`event: order\ndata: ${JSON.stringify(order)}\n\n`);
    };
    send(initial);

    if (initial.status === 'DELIVERED' || initial.status === 'CANCELLED') {
      res.end();
      return;
    }

    const listener = (order: OrderRecordView) => {
      if (order.user_id !== req.user!.id) return;
      send(order);
      if (order.status === 'DELIVERED' || order.status === 'CANCELLED') {
        cleanup();
        res.end();
      }
    };

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    const cleanup = () => {
      clearInterval(heartbeat);
      orderEventsBus.off(`order:${initial.id}`, listener);
    };

    orderEventsBus.on(`order:${initial.id}`, listener);
    req.on('close', cleanup);
  } catch (err) {
    sendError(res, err);
  }
});

// Bonus: Time-of-day & Weather-aware suggestions + G2 memory
commerceRouter.get('/suggestions', requireAuth, (req: AuthedRequest, res) => {
  res.json(getContextualSuggestions(req.user!));
});

// Bonus: Group Orders (shared link lets friends add items without signing in!)
commerceRouter.post('/group-orders', requireAuth, (req: AuthedRequest, res) => {
  try {
    const group = createGroupOrder(req.user!, req.body?.restaurant_id);
    res.status(201).json(group);
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.get('/group-orders/:code', (req, res) => {
  try {
    const group = getGroupOrder(req.params.code);
    let dishes: ReturnType<typeof mapDishRow>[] = [];
    if (group.restaurant_id) {
      const rows = getDb()
        .prepare('SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC LIMIT 25')
        .all(group.restaurant_id) as Record<string, unknown>[];
      dishes = rows.map(mapDishRow);
    }
    res.json({ ...group, available_dishes: dishes });
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.post('/group-orders/:code/items', (req, res) => {
  try {
    const { participant_name, dish_id, quantity } = req.body || {};
    if (!dish_id) {
      res.status(400).json({ error: 'MISSING_DISH', message: 'dish_id is required.' });
      return;
    }
    const group = addGroupOrderItem(
      req.params.code,
      String(participant_name || 'Friend'),
      String(dish_id),
      Number(quantity || 1)
    );
    res.status(201).json(group);
  } catch (err) {
    sendError(res, err);
  }
});

commerceRouter.post('/group-orders/:code/import', requireAuth, (req: AuthedRequest, res) => {
  try {
    res.json(importGroupOrderToCart(req.user!, req.params.code));
  } catch (err) {
    sendError(res, err);
  }
});
