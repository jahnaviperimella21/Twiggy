import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CITY_CENTERS, CONFIG, DietType, OrderStatus } from './config.js';
import { hashPassword, generateId } from './security.js';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  default_budget: number;
  is_eval: boolean;
  created_at: string;
}

export interface PublicUser {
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

export interface RestaurantRecord {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface DishRecord {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dir = path.dirname(CONFIG.dbPath);
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(CONFIG.dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedIfEmpty(db);
  dbInstance = db;
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function toPublicUser(u: UserRecord): PublicUser {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    city: u.city,
    address: u.address,
    lat: u.lat,
    lng: u.lng,
    diet: u.diet,
    allergens: u.allergens,
    default_budget: u.default_budget,
    created_at: u.created_at,
  };
}

export function mapUserRow(row: Record<string, unknown>): UserRecord {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    password_hash: String(row.password_hash),
    city: String(row.city),
    address: String(row.address),
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: String(row.diet) as DietType,
    allergens: safeJsonParse<string[]>(row.allergens_json, []),
    default_budget: Number(row.default_budget),
    is_eval: Boolean(row.is_eval),
    created_at: String(row.created_at),
  };
}

export function mapRestaurantRow(row: Record<string, unknown>): RestaurantRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    city: String(row.city),
    cuisine: String(row.cuisine),
    description: String(row.description),
    lat: Number(row.lat),
    lng: Number(row.lng),
    rating: Number(row.rating),
    open_hours: String(row.open_hours),
    is_open: Number(row.is_open) === 1,
    price_band: Number(row.price_band),
  };
}

export function mapDishRow(row: Record<string, unknown>): DishRecord {
  return {
    id: String(row.id),
    restaurant_id: String(row.restaurant_id),
    name: String(row.name),
    veg_type: String(row.veg_type) as 'veg' | 'egg' | 'nonveg',
    jain_friendly: Number(row.jain_friendly) === 1,
    spice_level: Number(row.spice_level),
    allergens: safeJsonParse<string[]>(row.allergens_json, []),
    price: Number(row.price),
    prep_minutes: Number(row.prep_minutes),
    rating: Number(row.rating),
  };
}

export function safeJsonParse<T>(val: unknown, fallback: T): T {
  if (typeof val !== 'string') return fallback;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT 'Bengaluru',
      address TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      diet TEXT NOT NULL DEFAULT 'veg',
      allergens_json TEXT NOT NULL DEFAULT '[]',
      default_budget INTEGER NOT NULL DEFAULT 500,
      is_eval INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS restaurants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      cuisine TEXT NOT NULL,
      description TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      rating REAL NOT NULL,
      open_hours TEXT NOT NULL,
      is_open INTEGER NOT NULL,
      price_band INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dishes (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      veg_type TEXT NOT NULL,
      jain_friendly INTEGER NOT NULL,
      spice_level INTEGER NOT NULL,
      allergens_json TEXT NOT NULL,
      price REAL NOT NULL,
      prep_minutes INTEGER NOT NULL,
      rating REAL NOT NULL,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city);
    CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id);
    CREATE INDEX IF NOT EXISTS idx_dishes_veg ON dishes(veg_type);

    CREATE TABLE IF NOT EXISTS cart_items (
      user_id TEXT NOT NULL,
      dish_id TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      added_at TEXT NOT NULL,
      PRIMARY KEY (user_id, dish_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (dish_id) REFERENCES dishes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_confirmations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      cart_hash TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal REAL NOT NULL,
      delivery_fee REAL NOT NULL,
      tax REAL NOT NULL,
      total REAL NOT NULL,
      eta_minutes INTEGER NOT NULL,
      delivery_address TEXT NOT NULL,
      requires_high_value_ack INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      restaurant_name TEXT NOT NULL,
      status TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal REAL NOT NULL,
      delivery_fee REAL NOT NULL,
      tax REAL NOT NULL,
      total REAL NOT NULL,
      eta_minutes INTEGER NOT NULL,
      delivery_address TEXT NOT NULL,
      notes TEXT,
      confirmation_id TEXT NOT NULL,
      cancel_reason TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);

    CREATE TABLE IF NOT EXISTS order_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL,
      status TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      tool_calls_json TEXT,
      meta_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS group_orders (
      code TEXT PRIMARY KEY,
      host_user_id TEXT NOT NULL,
      restaurant_id TEXT,
      restaurant_name TEXT,
      status TEXT NOT NULL DEFAULT 'OPEN',
      created_at TEXT NOT NULL,
      FOREIGN KEY (host_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS group_order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_code TEXT NOT NULL,
      participant_name TEXT NOT NULL,
      dish_id TEXT NOT NULL,
      dish_name TEXT NOT NULL,
      price REAL NOT NULL,
      quantity INTEGER NOT NULL,
      veg_type TEXT NOT NULL,
      allergens_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (group_code) REFERENCES group_orders(code) ON DELETE CASCADE
    );
  `);
}

function seedIfEmpty(db: DatabaseSync): void {
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM restaurants').get() as { cnt: number };
  if (countRow.cnt === 0) {
    const restaurantsPath = path.join(CONFIG.dataDir, 'restaurants.json');
    const dishesPath = path.join(CONFIG.dataDir, 'dishes.json');

    if (!fs.existsSync(restaurantsPath) || !fs.existsSync(dishesPath)) {
      throw new Error(`Dataset files missing in ${CONFIG.dataDir}`);
    }

    const restaurants = JSON.parse(fs.readFileSync(restaurantsPath, 'utf8')) as RestaurantRecord[];
    const dishes = JSON.parse(fs.readFileSync(dishesPath, 'utf8')) as DishRecord[];

    const insertRest = db.prepare(`
      INSERT OR REPLACE INTO restaurants
      (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertDish = db.prepare(`
      INSERT OR REPLACE INTO dishes
      (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens_json, price, prep_minutes, rating)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN TRANSACTION;');
    try {
      for (const r of restaurants) {
        insertRest.run(
          r.id,
          r.name,
          r.city,
          r.cuisine,
          r.description,
          r.lat,
          r.lng,
          r.rating,
          r.open_hours,
          r.is_open ? 1 : 0,
          r.price_band
        );
      }
      for (const d of dishes) {
        insertDish.run(
          d.id,
          d.restaurant_id,
          d.name,
          d.veg_type,
          d.jain_friendly ? 1 : 0,
          d.spice_level,
          JSON.stringify(d.allergens || []),
          d.price,
          d.prep_minutes,
          d.rating
        );
      }
      db.exec('COMMIT;');
      console.log(`[db] Seeded ${restaurants.length} restaurants and ${dishes.length} dishes.`);
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  // Seed one friendly demo user with past orders for G2 Preference Memory ("your usual")
  const existingDemo = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@twiggy.in') as
    | { id: string }
    | undefined;
  if (!existingDemo) {
    const center = CITY_CENTERS.Bengaluru;
    const demoId = 'usr_demo_aarav';
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO users
      (id, email, name, password_hash, city, address, lat, lng, diet, allergens_json, default_budget, is_eval, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      demoId,
      'demo@twiggy.in',
      'Aarav Sharma',
      hashPassword('twiggy123'),
      'Bengaluru',
      center.defaultAddress,
      center.lat,
      center.lng,
      'veg',
      JSON.stringify(['peanut']),
      500,
      now
    );

    // Seed two realistic delivered veg peanut-free orders for G2 memory
    const sampleDish = db
      .prepare(
        `SELECT d.*, r.name as r_name FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
         WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.veg_type = 'veg'
         AND d.allergens_json NOT LIKE '%peanut%' AND d.price <= 350 LIMIT 1`
      )
      .get() as Record<string, unknown> | undefined;

    if (sampleDish) {
      for (let i = 0; i < 2; i++) {
        const orderId = generateId('ord_seed', 4);
        const pastTime = new Date(Date.now() - (i + 2) * 86400 * 1000).toISOString();
        const price = Number(sampleDish.price);
        const tax = Math.round(price * CONFIG.gstRate * 100) / 100;
        const deliveryFee = price >= CONFIG.freeDeliveryAbove ? 0 : CONFIG.deliveryFeeFlat;
        const total = Math.round((price + tax + deliveryFee) * 100) / 100;
        const items = [
          {
            dish_id: String(sampleDish.id),
            name: String(sampleDish.name),
            quantity: 1,
            unit_price: price,
            line_total: price,
            veg_type: String(sampleDish.veg_type),
            jain_friendly: Number(sampleDish.jain_friendly) === 1,
            spice_level: Number(sampleDish.spice_level),
            allergens: safeJsonParse<string[]>(sampleDish.allergens_json, []),
          },
        ];
        db.prepare(`
          INSERT INTO orders
          (id, user_id, restaurant_id, restaurant_name, status, items_json, subtotal, delivery_fee, tax, total, eta_minutes, delivery_address, notes, confirmation_id, cancel_reason, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
        `).run(
          orderId,
          demoId,
          String(sampleDish.restaurant_id),
          String(sampleDish.r_name),
          'DELIVERED' satisfies OrderStatus,
          JSON.stringify(items),
          price,
          deliveryFee,
          tax,
          total,
          Number(sampleDish.prep_minutes) + 10,
          center.defaultAddress,
          'Seeded past order for preference memory',
          'cf_seed',
          pastTime,
          pastTime
        );
        db.prepare(
          'INSERT INTO order_events (order_id, status, message, created_at) VALUES (?, ?, ?, ?)'
        ).run(orderId, 'DELIVERED', 'Order delivered successfully.', pastTime);
      }
    }
    console.log('[db] Seeded demo user demo@twiggy.in / twiggy123');
  }
}
