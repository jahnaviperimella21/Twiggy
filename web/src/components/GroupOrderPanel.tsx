import React, { useEffect, useState } from 'react';
import { Check, Copy, Plus, ShoppingBag, Users } from 'lucide-react';
import { api } from '../api';
import type { Cart, GroupOrder, Restaurant, User } from '../types';

interface Props {
  user: User;
  initialCode?: string | null;
  onCartChange: (cart: Cart) => void;
}

export const GroupOrderPanel: React.FC<Props> = ({ user, initialCode, onCartChange }) => {
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [codeInput, setCodeInput] = useState(initialCode || '');
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedRest, setSelectedRest] = useState('');
  const [friendName, setFriendName] = useState('');
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    api
      .searchRestaurants({ city: user.city, include_closed: false, limit: 15 })
      .then((r) => {
        setRestaurants(r.restaurants);
        if (r.restaurants[0]) setSelectedRest(r.restaurants[0].id);
      })
      .catch(() => {});
  }, [user.city]);

  useEffect(() => {
    if (initialCode) {
      void joinGroup(initialCode);
    }
  }, [initialCode]);

  const createGroup = async () => {
    setMsg('');
    try {
      const g = await api.createGroupOrder(selectedRest || undefined);
      const full = await api.getGroupOrder(g.code);
      setGroup(full);
      setCodeInput(g.code);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to create group');
    }
  };

  const joinGroup = async (code: string) => {
    setMsg('');
    try {
      const full = await api.getGroupOrder(code.trim());
      setGroup(full);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Group not found');
    }
  };

  const addItem = async (dishId: string) => {
    if (!group) return;
    setMsg('');
    try {
      await api.addGroupOrderItem(group.code, friendName || 'Friend', dishId, 1);
      const full = await api.getGroupOrder(group.code);
      setGroup(full);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to add item');
    }
  };

  const importToCart = async () => {
    if (!group) return;
    setMsg('');
    try {
      const res = await api.importGroupOrder(group.code);
      onCartChange(res.cart);
      if (res.skipped.length > 0) {
        setMsg(
          `Imported safe items! Skipped ${res.skipped.length} item(s) blocked by your diet/allergen guardrails: ${res.skipped
            .map((s) => s.dish_name)
            .join(', ')}`
        );
      } else {
        setMsg('All group items imported into your live cart!');
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Import failed');
    }
  };

  const copyLink = () => {
    if (!group) return;
    const url = `${window.location.origin}/?group=${group.code}`;
    navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="h-full flex flex-col bg-[#F8F9FB] overflow-y-auto p-5 space-y-5">
      <div className="max-w-3xl mx-auto w-full space-y-5">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-[#FC8019]" />
            <div>
              <h2 className="font-bold text-slate-900">Group Order (Shared Link)</h2>
              <p className="text-xs text-slate-500">
                Create a link for friends to add dishes. Importing into your cart still enforces
                your safety guardrails!
              </p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-600">Start a new group</label>
              <div className="flex gap-2">
                <select
                  value={selectedRest}
                  onChange={(e) => setSelectedRest(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
                >
                  {restaurants.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.cuisine})
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => void createGroup()}
                  className="px-3.5 py-2 rounded-xl bg-[#FC8019] hover:bg-[#E06B0D] text-white text-xs font-bold cursor-pointer shrink-0"
                >
                  Create
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-600">Join by code</label>
              <div className="flex gap-2">
                <input
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="GRP-XXXXXX"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                />
                <button
                  onClick={() => void joinGroup(codeInput)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                >
                  Open
                </button>
              </div>
            </div>
          </div>

          {msg && (
            <div className="p-3 rounded-xl bg-orange-50 border border-orange-200 text-xs text-orange-900">
              {msg}
            </div>
          )}
        </div>

        {group && (
          <div className="grid md:grid-cols-2 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400">Code</span>
                  <div className="font-mono font-bold text-slate-900">{group.code}</div>
                </div>
                <button
                  onClick={copyLink}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied!' : 'Share Link'}
                </button>
              </div>

              <div className="text-xs text-slate-600">
                Restaurant: <strong>{group.restaurant_name || 'Pick first dish'}</strong>
              </div>

              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {group.items.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">
                    No friend items added yet.
                  </p>
                ) : (
                  group.items.map((item) => (
                    <div
                      key={item.id}
                      className="p-2 rounded-lg bg-slate-50 flex items-center justify-between text-xs"
                    >
                      <span>
                        <strong>{item.participant_name}:</strong> {item.quantity}× {item.dish_name}
                      </span>
                      <span className="font-semibold">₹{item.line_total}</span>
                    </div>
                  ))
                )}
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                <span className="font-bold text-sm">Total ₹{group.bill.total.toFixed(2)}</span>
                <button
                  onClick={() => void importToCart()}
                  disabled={group.items.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                >
                  <ShoppingBag className="w-3.5 h-3.5" /> Import to My Cart
                </button>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">
                  Add item as friend
                </label>
                <input
                  value={friendName}
                  onChange={(e) => setFriendName(e.target.value)}
                  placeholder="Friend's name (e.g. Rohan)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              <div className="space-y-1.5 max-h-64 overflow-y-auto">
                {(group.available_dishes || []).map((d) => (
                  <div
                    key={d.id}
                    className="p-2 rounded-lg border border-slate-100 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{d.name}</div>
                      <div className="text-[11px] text-slate-500">
                        ₹{d.price} · {d.veg_type}
                        {d.allergens.length > 0 ? ` · ${d.allergens.join(', ')}` : ''}
                      </div>
                    </div>
                    <button
                      onClick={() => void addItem(d.id)}
                      className="p-1.5 rounded-lg bg-orange-50 hover:bg-[#FC8019] text-[#C85A00] hover:text-white cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
