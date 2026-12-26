import React, { useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import type { Cart, ConfirmationMeta, Order, User } from '../types';

interface Props {
  cart: Cart | null;
  user: User;
  onCartChange: (cart: Cart) => void;
  onOrderPlaced: (order: Order) => void;
}

export const CartPanel: React.FC<Props> = ({ cart, user, onCartChange, onOrderPlaced }) => {
  const [preview, setPreview] = useState<ConfirmationMeta | null>(null);
  const [hvAck, setHvAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const updateQty = async (dishId: string, qty: number) => {
    setError('');
    setPreview(null);
    setHvAck(false);
    try {
      const updated = await api.updateCartItem(dishId, qty);
      onCartChange(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update cart');
    }
  };

  const handleClear = async () => {
    setPreview(null);
    setHvAck(false);
    setError('');
    const updated = await api.clearCart();
    onCartChange(updated);
  };

  const handlePreview = async () => {
    setBusy(true);
    setError('');
    try {
      const p = await api.previewOrder();
      setPreview({
        ...p,
        restaurant_name: p.restaurant?.name || cart?.restaurant?.name || '',
        high_value_stage: 'pending_first',
      });
      setHvAck(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setBusy(false);
    }
  };

  const handlePlace = async () => {
    if (!preview) return;
    setBusy(true);
    setError('');
    try {
      const order = await api.placeOrder(preview.confirmation_id, hvAck);
      setPreview(null);
      setHvAck(false);
      const empty = await api.getCart();
      onCartChange(empty);
      onOrderPlaced(order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order placement blocked');
    } finally {
      setBusy(false);
    }
  };

  const items = cart?.items || [];
  const budgetPct = cart && user.default_budget > 0
    ? Math.min(100, Math.round((cart.total / user.default_budget) * 100))
    : 0;

  return (
    <div className="h-full flex flex-col bg-white border-l border-slate-200">
      <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 text-[#FC8019]" />
          <h2 className="font-bold text-sm text-slate-900">Live Cart</h2>
          {cart && cart.item_count > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-orange-100 text-[#C85A00] text-[10px] font-bold">
              {cart.item_count}
            </span>
          )}
        </div>
        {items.length > 0 && (
          <button
            onClick={handleClear}
            className="text-slate-400 hover:text-red-500 p-1 rounded cursor-pointer"
            title="Clear cart"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Safety badge */}
      <div className="px-4 py-2 bg-emerald-50/70 border-b border-emerald-100 flex items-center gap-2 text-[11px] text-emerald-800">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
        <span className="truncate">
          <strong className="capitalize">{user.diet}</strong>
          {user.allergens.length > 0 ? ` · No ${user.allergens.join(', ')}` : ' · No allergen blocks'}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {items.length === 0 ? (
          <div className="text-center py-12 px-4">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-orange-50 flex items-center justify-center mb-3">
              <ShoppingBag className="w-6 h-6 text-[#FC8019]/70" />
            </div>
            <p className="text-sm font-semibold text-slate-700">Your cart is empty</p>
            <p className="text-xs text-slate-400 mt-1">
              Ask Genie to find food or browse restaurants. Updates sync live!
            </p>
          </div>
        ) : (
          <>
            {cart?.restaurant && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-xs text-slate-800 truncate">
                    {cart.restaurant.name}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      cart.restaurant.is_open
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {cart.restaurant.is_open ? 'OPEN' : 'CLOSED'}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-3 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" /> {cart.eta_minutes} mins
                  </span>
                  <span>{cart.restaurant.distance_km} km</span>
                </div>
              </div>
            )}

            <div className="space-y-2">
              {items.map((item) => (
                <div
                  key={item.dish_id}
                  className="p-3 rounded-xl border border-slate-100 bg-white flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-2.5 h-2.5 rounded-sm border flex items-center justify-center shrink-0 ${
                          item.veg_type === 'veg'
                            ? 'border-emerald-600'
                            : item.veg_type === 'egg'
                              ? 'border-amber-500'
                              : 'border-red-600'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            item.veg_type === 'veg'
                              ? 'bg-emerald-600'
                              : item.veg_type === 'egg'
                                ? 'bg-amber-500'
                                : 'bg-red-600'
                          }`}
                        />
                      </span>
                      <span className="text-xs font-semibold text-slate-800 truncate">
                        {item.name}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      ₹{item.unit_price} each · Spice {item.spice_level}/5
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                      <button
                        onClick={() => updateQty(item.dish_id, item.quantity - 1)}
                        className="p-1 hover:bg-slate-200 text-slate-600 cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="px-2 text-xs font-bold text-slate-800">{item.quantity}</span>
                      <button
                        onClick={() => updateQty(item.dish_id, item.quantity + 1)}
                        className="p-1 hover:bg-slate-200 text-slate-600 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                    <span className="text-xs font-bold text-slate-800">₹{item.line_total}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Warnings */}
            {cart?.warnings && cart.warnings.length > 0 && (
              <div className="space-y-1.5">
                {cart.warnings.map((w, i) => (
                  <div
                    key={i}
                    className={`p-2.5 rounded-xl border text-[11px] flex items-start gap-2 ${
                      cart.requires_high_value_confirm
                        ? 'bg-red-50 border-red-200 text-red-800'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Budget bar */}
            <div className="pt-1">
              <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                <span>Budget used</span>
                <span className={cart?.exceeds_user_budget ? 'text-red-600 font-semibold' : ''}>
                  ₹{cart?.total.toFixed(0)} / ₹{user.default_budget}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    cart?.requires_high_value_confirm
                      ? 'bg-red-500'
                      : cart?.exceeds_user_budget
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                  }`}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
            </div>

            {/* Bill breakdown */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Item Subtotal</span>
                <span>₹{cart?.subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Delivery Fee</span>
                <span>{cart?.delivery_fee === 0 ? 'FREE' : `₹${cart?.delivery_fee.toFixed(2)}`}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>GST (5%)</span>
                <span>₹{cart?.tax.toFixed(2)}</span>
              </div>
              <div className="pt-1.5 border-t border-slate-200 flex justify-between font-bold text-slate-900">
                <span>Grand Total</span>
                <span>₹{cart?.total.toFixed(2)}</span>
              </div>
            </div>
          </>
        )}

        {error && (
          <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}
      </div>

      {items.length > 0 && (
        <div className="p-4 border-t border-slate-100 bg-white space-y-2.5">
          {!preview ? (
            <button
              onClick={handlePreview}
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-[#FC8019] hover:bg-[#E06B0D] text-white font-semibold text-sm transition cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Validating…' : `Preview Order · ₹${cart?.total.toFixed(0)}`}
            </button>
          ) : (
            <div className="space-y-2">
              <div className="text-[11px] font-mono text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 truncate">
                ID: {preview.confirmation_id}
              </div>
              {preview.requires_high_value_confirmation && (
                <label className="flex items-start gap-2 text-[11px] text-red-800 bg-red-50 border border-red-200 p-2 rounded-lg cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hvAck}
                    onChange={(e) => setHvAck(e.target.checked)}
                    className="mt-0.5 accent-red-600"
                  />
                  <span>
                    I confirm placing this high-value order of{' '}
                    <strong>₹{preview.total.toFixed(2)}</strong> (&gt; ₹2,000).
                  </span>
                </label>
              )}
              <div className="flex gap-2">
                <button
                  onClick={() => setPreview(null)}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Back
                </button>
                <button
                  onClick={handlePlace}
                  disabled={busy || (preview.requires_high_value_confirmation && !hvAck)}
                  className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Placing…' : `Confirm & Pay ₹${preview.total.toFixed(0)}`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
