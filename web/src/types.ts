export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export interface User {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  default_budget: number;
  created_at: string;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  restaurant_name?: string;
  restaurant_is_open?: boolean;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  travel_minutes?: number;
  eta_minutes?: number;
  rating: number;
  is_safe_for_user?: boolean;
  safety_issues?: string[];
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  security_flag: boolean;
  security_note: string | null;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  avg_prep_minutes: number;
  travel_minutes: number;
  eta_minutes: number;
  safe_dish_count?: number;
  matching_dishes?: Dish[];
}

export interface CartItem {
  dish_id: string;
  name: string;
  restaurant_id: string;
  restaurant_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
}

export interface Cart {
  user_id: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
    eta_minutes: number;
    distance_km: number;
  } | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  user_budget: number;
  exceeds_user_budget: boolean;
  requires_high_value_confirm: boolean;
  warnings: string[];
  cart_hash: string;
}

export interface Order {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  notes: string | null;
  confirmation_id: string;
  cancel_reason: string | null;
  created_at: string;
  updated_at: string;
  events: { status: string; message: string; created_at: string }[];
}

export interface ToolTraceEntry {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  status: 'ok' | 'error';
  latency_ms: number;
  summary: string;
  result?: Record<string, unknown>;
}

export interface ConfirmationMeta {
  confirmation_id: string;
  total: number;
  eta_minutes: number;
  restaurant_name: string;
  requires_high_value_confirmation: boolean;
  high_value_stage: 'pending_first' | 'pending_second';
  expires_at: string;
  items: { dish_id: string; name: string; quantity: number; line_total: number }[];
  warnings: string[];
  delivery_address: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tool_calls: ToolTraceEntry[];
  confirmation?: ConfirmationMeta | null;
  active_order?: Order | null;
  streaming?: boolean;
  created_at: string;
}

export interface SuggestionsData {
  city: string;
  time_slot: string;
  weather: { condition: string; temp_c: number; vibe: string };
  message: string;
  quick_prompts: string[];
  dishes: Dish[];
  usual: {
    total_past_orders: number;
    favorite_restaurant: { id: string; name: string } | null;
    top_dishes: { dish_id: string; name: string; restaurant_name: string; price: number; count: number }[];
  } | null;
}

export interface GroupOrder {
  code: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  status: string;
  created_at: string;
  items: {
    id: number;
    participant_name: string;
    dish_id: string;
    dish_name: string;
    price: number;
    quantity: number;
    line_total: number;
    veg_type: string;
    allergens: string[];
  }[];
  bill: { subtotal: number; delivery_fee: number; tax: number; total: number };
  available_dishes?: Dish[];
}

export const ALLERGENS_LIST = [
  { id: 'peanut', label: 'Peanuts' },
  { id: 'tree_nut', label: 'Tree Nuts' },
  { id: 'dairy', label: 'Dairy' },
  { id: 'gluten', label: 'Gluten' },
  { id: 'soy', label: 'Soy' },
  { id: 'egg', label: 'Egg' },
  { id: 'shellfish', label: 'Shellfish' },
];

export const CITIES_LIST = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
