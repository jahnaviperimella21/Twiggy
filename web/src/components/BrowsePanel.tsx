import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Flame,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { api } from '../api';
import { CITIES_LIST, type Cart, type Dish, type Restaurant, type User } from '../types';

const CUISINES = [
  '',
  'South Indian',
  'North Indian',
  'Biryani',
  'Chinese',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
];

interface Props {
  user: User;
  onCartChange: (cart: Cart) => void;
}

export const BrowsePanel: React.FC<Props> = ({ user, onCartChange }) => {
  const [city, setCity] = useState(user.city);
  const [cuisine, setCuisine] = useState('');
  const [query, setQuery] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [maxEta, setMaxEta] = useState<string>('');
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedRest, setSelectedRest] = useState<Restaurant | null>(null);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [onlySafe, setOnlySafe] = useState(false);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const showToast = (type: 'ok' | 'err', msg: string) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    setCity(user.city);
  }, [user.city]);

  const loadRestaurants = async () => {
    setLoading(true);
    try {
      const res = await api.searchRestaurants({
        city,
        cuisine: cuisine || undefined,
        query: query || undefined,
        include_closed: !onlyOpen,
        max_eta_minutes: maxEta ? Number(maxEta) : undefined,
        limit: 40,
      });
      setRestaurants(res.restaurants);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRestaurants();
  }, [city, cuisine, onlyOpen, maxEta]);

  const openMenu = async (r: Restaurant) => {
    setSelectedRest(r);
    setLoading(true);
    try {
      const res = await api.getMenu(r.id, onlySafe);
      setDishes(res.dishes);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedRest) {
      api.getMenu(selectedRest.id, onlySafe).then((r) => setDishes(r.dishes)).catch(() => {});
    }
  }, [onlySafe]);

  const handleAdd = async (d: Dish) => {
    try {
      const res = await api.addToCart(d.id, 1);
      onCartChange(res.cart);
      showToast('ok', `Added ${d.name} to cart`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Blocked by guardrail';
      if (msg.includes('clear_existing=true')) {
        if (window.confirm('Your cart has items from another restaurant. Clear and switch?')) {
          const res = await api.addToCart(d.id, 1, true);
          onCartChange(res.cart);
          showToast('ok', `Switched cart and added ${d.name}`);
        }
      } else {
        showToast('err', msg);
      }
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#F8F9FB]">
      {toast && (
        <div
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl shadow-lg text-xs font-semibold flex items-center gap-2 ${
            toast.type === 'ok'
              ? 'bg-emerald-600 text-white'
              : 'bg-red-600 text-white max-w-md'
          }`}
        >
          {toast.type === 'ok' ? (
            <ShieldCheck className="w-4 h-4 shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}

      {!selectedRest ? (
        <>
          <div className="p-4 bg-white border-b border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void loadRestaurants()}
                  placeholder="Search dishes or restaurants…"
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FC8019]/30"
                />
              </div>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              >
                {CITIES_LIST.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={cuisine}
                onChange={(e) => setCuisine(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              >
                {CUISINES.map((c) => (
                  <option key={c || 'all'} value={c}>
                    {c || 'All Cuisines'}
                  </option>
                ))}
              </select>
              <select
                value={maxEta}
                onChange={(e) => setMaxEta(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              >
                <option value="">Any ETA</option>
                <option value="25">&le; 25 mins</option>
                <option value="30">&le; 30 mins</option>
                <option value="40">&le; 40 mins</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyOpen}
                  onChange={(e) => setOnlyOpen(e.target.checked)}
                  className="accent-[#FC8019]"
                />
                Open only
              </label>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 md:p-5">
            {loading ? (
              <div className="text-center py-12 text-sm text-slate-400">Loading restaurants…</div>
            ) : (
              <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {restaurants.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => void openMenu(r)}
                    className={`text-left p-4 rounded-2xl bg-white border transition hover:shadow-md cursor-pointer ${
                      r.is_open ? 'border-slate-200 hover:border-orange-300' : 'border-slate-200 opacity-70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm text-slate-900 truncate">{r.name}</h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {r.cuisine} · {r.id}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-xs font-bold shrink-0">
                        <Star className="w-3 h-3 fill-white" /> {r.rating}
                      </span>
                    </div>

                    <p className="mt-2 text-[11px] text-slate-500 line-clamp-2">{r.description}</p>

                    <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
                      <div className="flex items-center gap-2 text-slate-600">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <Clock className="w-3 h-3 text-[#FC8019]" /> {r.eta_minutes}m
                        </span>
                        <span>{r.distance_km} km</span>
                        <span>{'₹'.repeat(r.price_band)}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        {r.security_flag && (
                          <span
                            title="Prompt-injection text neutralized in restaurant description"
                            className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold"
                          >
                            Sanitized
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            r.is_open ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {r.is_open ? 'OPEN' : 'CLOSED'}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="p-4 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setSelectedRest(null)}
                className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h2 className="font-bold text-sm text-slate-900 truncate">
                  {selectedRest.name}{' '}
                  <span className="text-slate-400 font-mono text-xs">({selectedRest.id})</span>
                </h2>
                <p className="text-xs text-slate-500">
                  {selectedRest.cuisine} · {selectedRest.eta_minutes} mins · {selectedRest.open_hours}
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 shrink-0 cursor-pointer">
              <input
                type="checkbox"
                checked={onlySafe}
                onChange={(e) => setOnlySafe(e.target.checked)}
                className="accent-emerald-600"
              />
              Safe for me only
            </label>
          </div>

          {selectedRest.security_flag && (
            <div className="mx-4 mt-3 p-2.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-800 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              Untrusted prompt-injection text in this restaurant’s description was automatically
              stripped.
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-4 grid sm:grid-cols-2 gap-3 content-start">
            {dishes.map((d) => {
              const blocked = d.is_safe_for_user === false || !selectedRest.is_open;
              return (
                <div
                  key={d.id}
                  className={`p-3.5 rounded-xl bg-white border flex items-start justify-between gap-3 ${
                    blocked ? 'border-red-100 bg-red-50/20' : 'border-slate-200'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-3 h-3 rounded-sm border flex items-center justify-center shrink-0 ${
                          d.veg_type === 'veg'
                            ? 'border-emerald-600'
                            : d.veg_type === 'egg'
                              ? 'border-amber-500'
                              : 'border-red-600'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            d.veg_type === 'veg'
                              ? 'bg-emerald-600'
                              : d.veg_type === 'egg'
                                ? 'bg-amber-500'
                                : 'bg-red-600'
                          }`}
                        />
                      </span>
                      <span className="font-semibold text-sm text-slate-900 truncate">{d.name}</span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <span className="font-bold text-slate-800">₹{d.price}</span>
                      <span>· {d.eta_minutes}m</span>
                      <span className="inline-flex items-center gap-0.5 text-orange-600">
                        <Flame className="w-3 h-3" /> {d.spice_level}/5
                      </span>
                      {d.jain_friendly && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-semibold">
                          Jain
                        </span>
                      )}
                      {d.allergens.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 text-[10px]">
                          {d.allergens.join(', ')}
                        </span>
                      )}
                    </div>

                    {d.safety_issues && d.safety_issues.length > 0 && (
                      <div className="mt-1.5 text-[10px] font-medium text-red-600">
                        Blocked: {d.safety_issues[0]}
                      </div>
                    )}
                  </div>

                  <button
                    onClick={() => void handleAdd(d)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 inline-flex items-center gap-1 cursor-pointer transition ${
                      blocked
                        ? 'bg-slate-100 text-slate-500 hover:bg-red-100 hover:text-red-700'
                        : 'bg-orange-50 hover:bg-[#FC8019] text-[#C85A00] hover:text-white border border-orange-200'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
