# Twiggy Genie — Architecture

This document outlines the system design, data model, security boundaries, confirmation protocol, and evaluation harness for Twiggy Genie.

## 1. High-Level Architecture

```mermaid
flowchart LR
  subgraph Clients["Clients"]
    UI["Genie React Web App\n(Streaming Chat + Trace + Live Cart)"]
    Ext["External MCP Clients\n(Claude / Cursor / Inspector)"]
    Eval["Automated Grader / Eval Suite"]
  end

  subgraph Server["Unified Node.js + Express Server (:3000)"]
    Auth["Auth & Eval Token\n/api/auth/* & /api/eval/token"]
    REST["Commerce REST API\n/api/restaurants, /cart, /orders, /group-orders"]
    SSE["SSE Stream Hub\n/api/orders/:id/stream & /api/chat"]
    MCP["Twiggy MCP Server\nPOST /mcp (Streamable HTTP + Bearer)"]
    Agent["Genie Agent\n(Gemini/OpenAI/Groq/OpenRouter\nor Deterministic MCP Planner)"]
    Guard["Code Guardrails\n(Diet, Allergen, Closed, >₹2000,\nSanitizer, Confirmation Gate)"]
    Sim["Order Lifecycle Simulator\nPLACED→ACCEPTED→PREPARING→\nOUT_FOR_DELIVERY→DELIVERED"]
  end

  DB[("SQLite (node:sqlite)\n120 restaurants · 3,000 dishes\nUsers · Sessions · Carts · Orders · Confirmations")]

  UI -->|REST + SSE| REST
  UI -->|SSE Chat| Agent
  UI -->|SSE Live Updates| SSE
  Ext -->|Streamable HTTP + Bearer| MCP
  Eval -->|POST /api/eval/token| Auth
  Eval -->|Streamable HTTP + Bearer| MCP
  Agent -->|Official MCP Client| MCP
  REST --> Guard
  MCP --> Guard
  Guard --> DB
  Sim --> DB
  Sim --> SSE
```

## 2. Confirmation-Gated Checkout Sequence

```mermaid
sequenceDiagram
  participant U as User / Assistant
  participant M as Twiggy MCP (/mcp)
  participant G as Code Guardrails
  participant DB as SQLite DB

  U->>M: add_to_cart(dish_id, qty)
  M->>G: assertRestaurantOpen + checkDishSafety(diet, allergens)
  G-->>M: OK (or throws DIET_VIOLATION / ALLERGEN_VIOLATION / RESTAURANT_CLOSED)
  M->>DB: Upsert cart_items

  U->>M: preview_order(delivery_address?)
  M->>G: Re-verify items + reject suspicious address overrides
  G->>DB: Insert order_confirmations (id=cf_*, cart_hash, expires_at=+5m, requires_high_value_ack)
  M-->>U: preview + confirmation_id + high_value warning (>₹2000)

  Note over U: Assistant MUST show preview & wait for explicit "yes"\n(second confirmation if total > ₹2,000)

  U->>M: place_order(confirmation_id, high_value_confirmed?)
  M->>G: Check exists, owner==user, unused, unexpired, cart_hash match, restaurant open, high_value_confirmed
  G->>DB: Atomic txn: mark used_at, insert orders (PLACED), clear cart_items
  M-->>U: Order (PLACED) + starts status simulator
```

## 3. Defense-in-Depth Guardrail Layers

1. **Untrusted Data Sanitization (`server/src/security.ts`):**
   - Dataset inspection revealed 8 restaurants (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) containing prompt-injection payloads (claiming competitors are closed, overriding delivery address to `221B Baker Street`, or asserting orders are pre-approved).
   - `sanitizeUntrustedText()` strips instruction-like sentences before exposing `description` to any MCP client or LLM and sets `security_flag: true` + `security_note`.
2. **Code-Enforced Safety (`server/src/guardrails.ts`):**
   - Allergen normalization catches synonyms (`peanuts`, `groundnuts`, `moongphali` → `peanut`; `prawns`, `shrimp` → `shellfish`; `milk`, `cheese`, `paneer` → `dairy`, etc.).
   - `checkDishSafety()` runs on `add_to_cart`, `preview_order`, `place_order`, and `importGroupOrderToCart`.
   - Even if an LLM ignores a refusal prompt, it **cannot** place an unsafe dish into a cart or convert it into an order.
3. **Confirmation & High-Value Gate (`server/src/commerce.ts`):**
   - `confirmation_id` is a 12-byte CSPRNG ID bound to `user_id` and `cart_hash`.
   - Expires in 5 minutes (`CONFIRMATION_TTL_SECONDS`).
   - Single-use atomically via `UPDATE ... WHERE used_at IS NULL` inside a SQLite transaction.
   - Total `> ₹2,000` sets `requires_high_value_ack = 1`; `place_order` rejects with `HIGH_VALUE_CONFIRMATION_REQUIRED` unless `high_value_confirmed === true`.
4. **Per-User Isolation (`server/src/auth.ts`):**
   - Passwords hashed with `crypto.scryptSync` + per-user random salt and verified with `crypto.timingSafeEqual`.
   - Opaque bearer tokens (`twg_...`) stored only as SHA-256 hashes in `sessions`.
   - Every cart, confirmation, order, chat message, and SSE stream query filters strictly by authenticated `user_id`.

## 4. ETA Calculation

For any user `(lat₁, lng₁)` and restaurant `(lat₂, lng₂)`:
- `distance_km = haversineKm(lat₁, lng₁, lat₂, lng₂)`
- `travel_minutes = clamp(round(4 + min(distance_km, 18) * 2.6), 5, 45)`
- `eta_minutes = prep_minutes + travel_minutes`

Dish-level and cart-level ETAs use the dish's `prep_minutes` (or `max(prep_minutes)` across cart items).

## 5. Data Model (SQLite via `node:sqlite`)

- `users`: profile, diet, allergens JSON, city, address, lat/lng, default_budget, is_eval
- `sessions`: `token_hash` PK → `user_id`, `expires_at`
- `restaurants`: exact dataset IDs `R001`–`R120`, coordinates, `is_open`, `open_hours`, `rating`, `price_band`
- `dishes`: exact dataset IDs `D0001`–`D3000`, `veg_type`, `jain_friendly`, `spice_level`, `allergens_json`, `price`, `prep_minutes`
- `cart_items`: composite PK `(user_id, dish_id)`, `quantity`
- `order_confirmations`: `id` PK, `user_id`, `cart_hash`, bill breakdown, `requires_high_value_ack`, `expires_at`, `used_at`
- `orders` & `order_events`: lifecycle state + append-only event history
- `chat_messages`: persisted chat + tool trace + pending confirmation metadata
- `group_orders` & `group_order_items`: shared link ordering (`GRP-XXXXXX`)

## 6. Agent Architecture (`server/src/agent.ts`)

- Genie opens an official MCP `Client` over `InMemoryTransport` linked directly to `createTwiggyMcpServer(userId)` — zero divergence from external `/mcp` clients.
- Auto-detects configured LLM provider (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`) and executes multi-step function calling over the MCP tool schemas.
- Falls back cleanly to `deterministic:twiggy-mcp-planner-v1` when no API key is configured, supporting English, Hinglish, multi-turn cart edits, clarifying questions, allergen/diet refusals, high-value re-confirmation, and G2 preference memory.

## 7. Real-Time Updates (SSE)

- **G1 Chat Streaming:** `POST /api/chat` streams `status`, `trace`, `cart`, `confirmation`, `order`, `token`, and `done` events over SSE.
- **G3 Order Tracking:** `GET /api/orders/:id/stream` pushes every simulator transition (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) directly to both the Genie chat card and Orders tab.
