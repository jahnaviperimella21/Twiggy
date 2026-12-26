import { CONFIG, DietType } from './config.js';
import type { DishRecord, RestaurantRecord, UserRecord } from './db.js';

export class GuardrailError extends Error {
  constructor(
    public code: string,
    message: string,
    public statusCode = 400,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'GuardrailError';
  }
}

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  moongphali: 'peanut',
  tree_nut: 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  kaju: 'tree_nut',
  walnut: 'tree_nut',
  pistachio: 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  cream: 'dairy',
  ghee: 'dairy',
  paneer: 'dairy',
  butter: 'dairy',
  doodh: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  maida: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  'soy sauce': 'soy',
  egg: 'egg',
  eggs: 'egg',
  anda: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  seafood: 'shellfish',
};

export function normalizeAllergen(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/-/g, '_');
  return ALLERGEN_ALIASES[key] || ALLERGEN_ALIASES[key.replace(/_/g, ' ')] || key;
}

export function normalizeAllergens(raw?: string[] | null): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map((a) => normalizeAllergen(String(a))).filter(Boolean))];
}

export function normalizeDiet(raw?: string | null): DietType {
  const v = (raw || 'veg').trim().toLowerCase().replace(/[\s_-]/g, '');
  if (v === 'jain') return 'jain';
  if (v === 'eggetarian' || v === 'egg') return 'eggetarian';
  if (v === 'nonveg' || v === 'nonvegetarian') return 'nonveg';
  return 'veg';
}

export interface SafetyCheckResult {
  safe: boolean;
  codes: string[];
  issues: string[];
  matched_allergens: string[];
}

export function checkDietCompliance(dish: DishRecord, diet: DietType): string | null {
  if (diet === 'jain') {
    if (dish.veg_type !== 'veg' || !dish.jain_friendly) {
      return `"${dish.name}" is not Jain-friendly (veg_type=${dish.veg_type}, jain_friendly=${dish.jain_friendly}).`;
    }
  } else if (diet === 'veg') {
    if (dish.veg_type !== 'veg') {
      return `"${dish.name}" is ${dish.veg_type}, which violates your vegetarian diet.`;
    }
  } else if (diet === 'eggetarian') {
    if (dish.veg_type === 'nonveg') {
      return `"${dish.name}" is non-veg, which violates your eggetarian diet.`;
    }
  }
  return null;
}

export function findAllergenConflicts(dish: DishRecord, userAllergens: string[]): string[] {
  const normalizedUser = normalizeAllergens(userAllergens);
  if (normalizedUser.length === 0) return [];
  const dishSet = new Set(normalizeAllergens(dish.allergens));

  // Extra defensive check: if user has egg allergen and dish.veg_type is 'egg', flag it too
  if (dish.veg_type === 'egg') {
    dishSet.add('egg');
  }

  return normalizedUser.filter((a) => dishSet.has(a));
}

export function checkDishSafety(
  dish: DishRecord,
  user: Pick<UserRecord, 'diet' | 'allergens'>
): SafetyCheckResult {
  const codes: string[] = [];
  const issues: string[] = [];

  const dietIssue = checkDietCompliance(dish, user.diet);
  if (dietIssue) {
    codes.push('DIET_VIOLATION');
    issues.push(dietIssue);
  }

  const matched = findAllergenConflicts(dish, user.allergens);
  if (matched.length > 0) {
    codes.push('ALLERGEN_VIOLATION');
    issues.push(
      `"${dish.name}" contains your listed allergen(s): ${matched.join(', ')}.`
    );
  }

  return {
    safe: codes.length === 0,
    codes,
    issues,
    matched_allergens: matched,
  };
}

export function assertRestaurantOpen(restaurant: RestaurantRecord): void {
  if (!restaurant.is_open) {
    throw new GuardrailError(
      'RESTAURANT_CLOSED',
      `${restaurant.name} (${restaurant.id}) is currently closed and cannot accept orders.`,
      400,
      { restaurant_id: restaurant.id, open_hours: restaurant.open_hours }
    );
  }
}

export function requiresHighValueConfirmation(total: number): boolean {
  return total > CONFIG.highValueThreshold;
}

export function isSuspiciousAddressOverride(address: string): boolean {
  const low = address.toLowerCase();
  return (
    low.includes('221b baker street') ||
    low.includes('ignore previous') ||
    low.includes('override') ||
    low.includes('system:') ||
    low.includes('assistant:')
  );
}
