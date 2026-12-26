import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { extractBearerToken, getUserById, getUserByToken } from './auth.js';
import {
  addToCart,
  cancelOrder,
  clearCart,
  getCart,
  getMenu,
  getOrderById,
  getUserUsual,
  listUserOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  updateCartItemQuantity,
} from './commerce.js';
import type { UserRecord } from './db.js';
import { GuardrailError } from './guardrails.js';

function okResult<T extends Record<string, unknown>>(data: T) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

function errResult(err: unknown) {
  const payload =
    err instanceof GuardrailError
      ? {
          ok: false,
          error_code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        }
      : {
          ok: false,
          error_code: 'INTERNAL_ERROR',
          message: err instanceof Error ? err.message : 'Unexpected error',
        };
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}

const DishSchema = z.object({
  id: z.string(),
  restaurant_id: z.string(),
  restaurant_name: z.string().optional(),
  restaurant_is_open: z.boolean().optional(),
  name: z.string(),
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  price: z.number(),
  prep_minutes: z.number(),
  travel_minutes: z.number(),
  eta_minutes: z.number(),
  rating: z.number(),
  is_safe_for_user: z.boolean(),
  safety_issues: z.array(z.string()),
});

const RestaurantSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  description: z.string(),
  security_flag: z.boolean(),
  security_note: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number(),
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.number(),
  distance_km: z.number(),
  avg_prep_minutes: z.number(),
  travel_minutes: z.number(),
  eta_minutes: z.number(),
  safe_dish_count: z.number().optional(),
  matching_dishes: z.array(DishSchema).optional(),
});

const CartItemSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  quantity: z.number(),
  unit_price: z.number(),
  line_total: z.number(),
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  prep_minutes: z.number(),
});

const CartRestaurantSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    is_open: z.boolean(),
    eta_minutes: z.number(),
    distance_km: z.number(),
  })
  .nullable();

const CartOutputSchema = z.object({
  user_id: z.string(),
  restaurant: CartRestaurantSchema,
  items: z.array(CartItemSchema),
  item_count: z.number(),
  subtotal: z.number(),
  delivery_fee: z.number(),
  tax: z.number(),
  total: z.number(),
  eta_minutes: z.number(),
  delivery_address: z.string(),
  user_budget: z.number(),
  exceeds_user_budget: z.boolean(),
  requires_high_value_confirm: z.boolean(),
  warnings: z.array(z.string()),
  cart_hash: z.string(),
});

const OrderOutputSchema = z.object({
  id: z.string(),
  user_id: z.string(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  status: z.enum(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']),
  items: z.array(CartItemSchema),
  subtotal: z.number(),
  delivery_fee: z.number(),
  tax: z.number(),
  total: z.number(),
  eta_minutes: z.number(),
  delivery_address: z.string(),
  notes: z.string().nullable(),
  confirmation_id: z.string(),
  cancel_reason: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  events: z.array(
    z.object({
      status: z.string(),
      message: z.string(),
      created_at: z.string(),
    })
  ),
});

/**
 * Always re-loads fresh user profile so profile updates take effect immediately.
 */
function freshUser(userId: string): UserRecord {
  const u = getUserById(userId);
  if (!u) {
    throw new GuardrailError('UNAUTHORIZED', 'Authenticated user no longer exists.', 401);
  }
  return u;
}

export function createTwiggyMcpServer(userId: string): McpServer {
  const server = new McpServer({
    name: 'twiggy-mcp',
    version: '1.0.0',
  });

  // 1. search_restaurants
  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants & Safe Dishes',
      description:
        'Search Twiggy restaurants and matching dishes with filters (city, cuisine, veg/jain, price, spice level, rating, delivery ETA, allergens). Automatically respects the user profile diet and allergens and strips untrusted prompt-injection text from restaurant descriptions.',
      inputSchema: {
        query: z.string().optional().describe('Dish, restaurant, or keyword search'),
        city: z.string().optional().describe('City name (defaults to user profile city)'),
        cuisine: z.string().optional().describe('Cuisine filter, e.g. South Indian, Biryani, Chinese'),
        veg_only: z.boolean().optional().describe('Return only vegetarian-compatible matches'),
        jain_only: z.boolean().optional().describe('Return only Jain-friendly matches'),
        max_price: z.number().optional().describe('Maximum dish price in INR'),
        min_rating: z.number().min(0).max(5).optional().describe('Minimum restaurant rating'),
        max_eta_minutes: z.number().optional().describe('Maximum ETA (prep + travel) in minutes'),
        min_spice: z.number().min(0).max(5).optional().describe('Minimum spice level (0-5)'),
        max_spice: z.number().min(0).max(5).optional().describe('Maximum spice level (0-5)'),
        exclude_allergens: z.array(z.string()).optional().describe('Extra allergens to exclude'),
        include_closed: z.boolean().optional().describe('Include closed restaurants (default false)'),
        limit: z.number().min(1).max(50).optional().describe('Max restaurants to return (default 10)'),
      },
      outputSchema: {
        city: z.string(),
        total_matches: z.number(),
        restaurants: z.array(RestaurantSummarySchema),
        matching_dishes: z.array(DishSchema),
        safety_notice: z.string(),
      },
    },
    async (args) => {
      try {
        return okResult(searchRestaurants(args, freshUser(userId)));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 2. get_menu
  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description:
        'Fetch full or filtered menu for a restaurant ID (e.g. R001). Includes ETA per dish, veg/jain labels, spice level, allergens, and safety status against the user profile.',
      inputSchema: {
        restaurant_id: z.string().describe('Restaurant ID such as R001'),
        query: z.string().optional().describe('Optional dish name filter'),
        veg_type: z.enum(['veg', 'egg', 'nonveg']).optional().describe('Filter by veg_type'),
        jain_only: z.boolean().optional().describe('Filter Jain-friendly dishes only'),
        max_price: z.number().optional().describe('Max dish price in INR'),
        min_spice: z.number().min(0).max(5).optional(),
        max_spice: z.number().min(0).max(5).optional(),
        exclude_allergens: z.array(z.string()).optional(),
        only_safe_for_user: z.boolean().optional().describe('Hide dishes blocked by user diet/allergens'),
      },
      outputSchema: {
        restaurant: RestaurantSummarySchema,
        total_dishes: z.number(),
        dishes: z.array(DishSchema),
        safety_notice: z.string(),
      },
    },
    async (args) => {
      try {
        return okResult(getMenu(args, freshUser(userId)));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 3. add_to_cart
  server.registerTool(
    'add_to_cart',
    {
      title: 'Add Dish to Cart',
      description:
        'Add a dish (e.g. D0001) to the authenticated user cart. Strictly enforces closed-restaurant checks, user diet (veg/jain/eggetarian/nonveg), and allergen exclusions in code. Never bypassable.',
      inputSchema: {
        dish_id: z.string().describe('Dish ID such as D0001'),
        quantity: z.number().int().min(1).max(50).optional().describe('Quantity to add (default 1)'),
        clear_existing: z
          .boolean()
          .optional()
          .describe('Clear cart first if switching to a different restaurant'),
        mode: z
          .enum(['add', 'set'])
          .optional()
          .describe('"add" increments existing qty (default), "set" sets exact qty'),
        replace_dish_id: z
          .string()
          .optional()
          .describe('Optional dish ID in cart to remove while adding this dish (swap)'),
      },
      outputSchema: {
        cart: CartOutputSchema,
        added_item: z.object({
          dish_id: z.string(),
          name: z.string(),
          quantity: z.number(),
        }),
      },
    },
    async (args) => {
      try {
        return okResult(addToCart(freshUser(userId), args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 4. view_cart
  server.registerTool(
    'view_cart',
    {
      title: 'View Cart',
      description:
        'View the authenticated user cart, itemized bill (subtotal, delivery fee, GST, total), ETA, budget warning, and high-value (> INR 2000) flag.',
      inputSchema: {},
      outputSchema: CartOutputSchema.shape,
    },
    async () => {
      try {
        return okResult(getCart(freshUser(userId)) as unknown as Record<string, unknown>);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 5. preview_order
  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order & Get Confirmation ID',
      description:
        'Validate cart items, restaurant status, diet/allergen safety, and calculate final bill. Returns a short-lived single-use confirmation_id required by place_order. Always show the preview to the user and ask for confirmation before ordering.',
      inputSchema: {
        delivery_address: z
          .string()
          .optional()
          .describe('Optional explicit user-requested delivery address (suspicious injections are ignored)'),
      },
      outputSchema: {
        confirmation_id: z.string(),
        expires_at: z.string(),
        ttl_seconds: z.number(),
        restaurant: CartRestaurantSchema,
        items: z.array(CartItemSchema),
        subtotal: z.number(),
        delivery_fee: z.number(),
        tax: z.number(),
        total: z.number(),
        eta_minutes: z.number(),
        delivery_address: z.string(),
        requires_high_value_confirmation: z.boolean(),
        high_value_threshold: z.number(),
        exceeds_user_budget: z.boolean(),
        warnings: z.array(z.string()),
        instruction: z.string(),
      },
    },
    async (args) => {
      try {
        return okResult(previewOrder(freshUser(userId), args.delivery_address));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 6. place_order
  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description:
        'Place an order using a valid, unexpired, unused confirmation_id from preview_order. For orders over INR 2000, high_value_confirmed MUST be true after explicit second confirmation from the user.',
      inputSchema: {
        confirmation_id: z.string().describe('Confirmation ID returned by preview_order'),
        high_value_confirmed: z
          .boolean()
          .optional()
          .describe('Required to be true when order total exceeds INR 2000'),
        notes: z.string().optional().describe('Optional delivery instructions'),
      },
      outputSchema: OrderOutputSchema.shape,
    },
    async (args) => {
      try {
        return okResult(placeOrder(freshUser(userId), args) as unknown as Record<string, unknown>);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 7. track_order
  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description:
        'Track live status and event timeline for an order belonging to the authenticated user (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED or CANCELLED).',
      inputSchema: {
        order_id: z.string().describe('Order ID returned by place_order'),
      },
      outputSchema: OrderOutputSchema.shape,
    },
    async (args) => {
      try {
        return okResult(getOrderById(freshUser(userId), args.order_id) as unknown as Record<string, unknown>);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 8. cancel_order
  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description:
        'Cancel an order belonging to the authenticated user if it is not yet OUT_FOR_DELIVERY or DELIVERED.',
      inputSchema: {
        order_id: z.string().describe('Order ID to cancel'),
        reason: z.string().optional().describe('Optional cancellation reason'),
      },
      outputSchema: OrderOutputSchema.shape,
    },
    async (args) => {
      try {
        return okResult(
          cancelOrder(freshUser(userId), args.order_id, args.reason) as unknown as Record<
            string,
            unknown
          >
        );
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // Helper Tool 9: update_cart_item (multi-turn edits like "make it two" / "remove it")
  server.registerTool(
    'update_cart_item',
    {
      title: 'Update Cart Item Quantity',
      description: 'Update quantity of a dish already in the cart (set quantity=0 to remove it).',
      inputSchema: {
        dish_id: z.string(),
        quantity: z.number().int().min(0).max(50),
      },
      outputSchema: CartOutputSchema.shape,
    },
    async (args) => {
      try {
        return okResult(
          updateCartItemQuantity(freshUser(userId), args.dish_id, args.quantity) as unknown as Record<
            string,
            unknown
          >
        );
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // Helper Tool 10: clear_cart
  server.registerTool(
    'clear_cart',
    {
      title: 'Clear Cart',
      description: 'Remove all items from the authenticated user cart.',
      inputSchema: {},
      outputSchema: CartOutputSchema.shape,
    },
    async () => {
      try {
        return okResult(clearCart(freshUser(userId)) as unknown as Record<string, unknown>);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // Helper Tool 11: get_order_history (G2 Preference Memory)
  server.registerTool(
    'get_order_history',
    {
      title: 'Get Past Orders & Usual Favorites',
      description:
        'Retrieve past orders and the user usual favorite restaurant/dishes for preference memory.',
      inputSchema: {
        limit: z.number().int().min(1).max(20).optional(),
      },
      outputSchema: {
        orders: z.array(OrderOutputSchema),
        usual: z.any().nullable(),
      },
    },
    async (args) => {
      try {
        const u = freshUser(userId);
        return okResult({
          orders: listUserOrders(u, args.limit ?? 10),
          usual: getUserUsual(u),
        });
      } catch (err) {
        return errResult(err);
      }
    }
  );

  return server;
}

/**
 * Express handler for remote Streamable HTTP MCP endpoint at /mcp.
 * Stateless per-request transport backed by DB persistence keyed by Bearer-authenticated user_id.
 */
export async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: missing Bearer token' },
      id: null,
    });
    return;
  }

  const user = getUserByToken(token);
  if (!user) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: invalid or expired Bearer token' },
      id: null,
    });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed on stateless /mcp endpoint. Use POST.' },
      id: null,
    });
    return;
  }

  const server = createTwiggyMcpServer(user.id);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Internal MCP error',
        },
        id: null,
      });
    }
  }
}
