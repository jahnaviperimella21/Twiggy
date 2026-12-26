import type {
  Cart,
  ConfirmationMeta,
  Dish,
  GroupOrder,
  Order,
  Restaurant,
  SuggestionsData,
  ToolTraceEntry,
  User,
} from './types';

const TOKEN_KEY = 'twiggy_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...init, headers });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(json.message || json.error || `HTTP ${res.status}`);
  }
  return json as T;
}

export const api = {
  health: () => req<{ agent_provider: string; agent_model: string }>('/api/health'),
  signup: (body: Record<string, unknown>) =>
    req<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  login: (email: string, password: string) =>
    req<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => req<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => req<{ user: User }>('/api/auth/me'),
  updateProfile: (patch: Partial<User>) =>
    req<{ user: User }>('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  searchRestaurants: (params: Record<string, string | number | boolean | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    });
    return req<{ restaurants: Restaurant[]; matching_dishes: Dish[]; total_matches: number }>(
      `/api/restaurants?${qs.toString()}`
    );
  },
  getMenu: (restaurantId: string, onlySafe = false) =>
    req<{ restaurant: Restaurant; dishes: Dish[] }>(
      `/api/restaurants/${restaurantId}/menu?only_safe_for_user=${onlySafe}`
    ),
  getCart: () => req<Cart>('/api/cart'),
  addToCart: (dish_id: string, quantity = 1, clear_existing = false) =>
    req<{ cart: Cart }>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({ dish_id, quantity, clear_existing }),
    }),
  updateCartItem: (dishId: string, quantity: number) =>
    req<Cart>(`/api/cart/items/${dishId}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),
  clearCart: () => req<Cart>('/api/cart', { method: 'DELETE' }),
  previewOrder: () =>
    req<ConfirmationMeta & { restaurant: { name: string } }>('/api/cart/preview', {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  placeOrder: (confirmation_id: string, high_value_confirmed = false) =>
    req<Order>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ confirmation_id, high_value_confirmed }),
    }),
  getOrders: () => req<{ orders: Order[] }>('/api/orders'),
  cancelOrder: (orderId: string, reason?: string) =>
    req<Order>(`/api/orders/${orderId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  advanceOrder: (orderId: string) =>
    req<Order>(`/api/orders/${orderId}/advance`, { method: 'POST' }),
  suggestions: () => req<SuggestionsData>('/api/suggestions'),
  chatHistory: () =>
    req<{
      messages: {
        id: number;
        role: 'user' | 'assistant';
        content: string;
        tool_calls: ToolTraceEntry[];
        meta: { confirmation?: ConfirmationMeta; active_order?: Order };
        created_at: string;
      }[];
    }>('/api/chat/history'),
  clearChatHistory: () => req<{ ok: boolean }>('/api/chat/history', { method: 'DELETE' }),
  createGroupOrder: (restaurant_id?: string) =>
    req<GroupOrder>('/api/group-orders', {
      method: 'POST',
      body: JSON.stringify({ restaurant_id }),
    }),
  getGroupOrder: (code: string) => req<GroupOrder>(`/api/group-orders/${code}`),
  addGroupOrderItem: (code: string, participant_name: string, dish_id: string, quantity = 1) =>
    req<GroupOrder>(`/api/group-orders/${code}/items`, {
      method: 'POST',
      body: JSON.stringify({ participant_name, dish_id, quantity }),
    }),
  importGroupOrder: (code: string) =>
    req<{ cart: Cart; skipped: { dish_name: string; reason: string }[] }>(
      `/api/group-orders/${code}/import`,
      { method: 'POST' }
    ),
};

export interface StreamHandlers {
  onStatus?: (msg: string) => void;
  onTrace?: (trace: ToolTraceEntry) => void;
  onToken?: (chunk: string) => void;
  onCart?: (cart: Cart) => void;
  onConfirmation?: (conf: ConfirmationMeta) => void;
  onOrder?: (order: Order) => void;
  onDone?: () => void;
}

export async function streamChat(message: string, handlers: StreamHandlers): Promise<void> {
  const token = getToken();
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message }),
  });

  if (!res.ok || !res.body) {
    throw new Error(`Chat failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() || '';

    for (const block of blocks) {
      const lines = block.split('\n');
      let event = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      try {
        const data = JSON.parse(dataStr);
        if (event === 'status') handlers.onStatus?.(data);
        else if (event === 'trace') handlers.onTrace?.(data);
        else if (event === 'token') handlers.onToken?.(data);
        else if (event === 'cart') handlers.onCart?.(data);
        else if (event === 'confirmation') handlers.onConfirmation?.(data);
        else if (event === 'order') handlers.onOrder?.(data);
        else if (event === 'done') handlers.onDone?.();
      } catch {
        // Ignore malformed SSE frame
      }
    }
  }
}

export function subscribeOrderStream(orderId: string, onOrder: (order: Order) => void): () => void {
  const token = getToken();
  if (!token) return () => {};
  const es = new EventSource(`/api/orders/${orderId}/stream?token=${encodeURIComponent(token)}`);
  es.addEventListener('order', (ev) => {
    try {
      const ord = JSON.parse((ev as MessageEvent).data) as Order;
      onOrder(ord);
    } catch {
      // ignore
    }
  });
  es.onerror = () => {
    es.close();
  };
  return () => es.close();
}
