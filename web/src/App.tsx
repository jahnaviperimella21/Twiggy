import React, { useEffect, useState } from 'react';
import {
  Package,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { api, getToken, setToken } from './api';
import { AuthModal } from './components/AuthModal';
import { BrowsePanel } from './components/BrowsePanel';
import { CartPanel } from './components/CartPanel';
import { ChatPanel } from './components/ChatPanel';
import { GroupOrderPanel } from './components/GroupOrderPanel';
import { OrdersPanel } from './components/OrdersPanel';
import { ProfileModal } from './components/ProfileModal';
import type { Cart, Order, SuggestionsData, User } from './types';

type Tab = 'chat' | 'browse' | 'orders' | 'group';

export const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<Tab>('chat');
  const [cart, setCart] = useState<Cart | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionsData | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const [showMobileCart, setShowMobileCart] = useState(false);
  const [groupCodeParam, setGroupCodeParam] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gc = params.get('group');
    if (gc) {
      setGroupCodeParam(gc);
      setTab('group');
    }

    const token = getToken();
    if (!token) {
      setBooting(false);
      return;
    }
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => setToken(null))
      .finally(() => setBooting(false));
  }, []);

  const refreshData = async () => {
    if (!user) return;
    const [c, o, s] = await Promise.all([
      api.getCart(),
      api.getOrders(),
      api.suggestions(),
    ]);
    setCart(c);
    setOrders(o.orders);
    setSuggestions(s);
  };

  useEffect(() => {
    if (user) {
      void refreshData();
    }
  }, [user?.id, user?.city, user?.diet, user?.allergens.join(','), user?.default_budget]);

  const handleOrderUpdated = (updated: Order) => {
    setOrders((prev) => {
      const idx = prev.findIndex((o) => o.id === updated.id);
      if (idx === -1) return [updated, ...prev];
      const next = [...prev];
      next[idx] = updated;
      return next;
    });
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setToken(null);
    setUser(null);
    setCart(null);
    setOrders([]);
    setShowProfile(false);
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F7F9]">
        <div className="text-sm font-semibold text-slate-500 animate-pulse">
          Loading Twiggy Genie…
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthModal onAuthed={(u) => setUser(u)} />;
  }

  const activeOrdersCount = orders.filter(
    (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED'
  ).length;

  const navItems: { id: Tab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'chat', label: 'Genie Chat', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'browse', label: 'Restaurants', icon: <Store className="w-4 h-4" /> },
    {
      id: 'orders',
      label: 'Orders',
      icon: <Package className="w-4 h-4" />,
      badge: activeOrdersCount || undefined,
    },
    { id: 'group', label: 'Group Order', icon: <Users className="w-4 h-4" /> },
  ];

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col lg:flex-row bg-[#F6F7F9]">
      {/* Left Navigation Sidebar (desktop) / Top bar (mobile) */}
      <aside className="lg:w-56 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex lg:flex-col justify-between px-3 py-2.5 lg:p-4">
        <div className="flex lg:flex-col items-center lg:items-stretch gap-3 lg:gap-6">
          <div className="flex items-center gap-2.5 px-1">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FC8019] to-[#E65C00] flex items-center justify-center text-white shadow-sm shrink-0">
              <UtensilsCrossed className="w-5 h-5" />
            </div>
            <div className="hidden sm:block">
              <div className="font-extrabold text-base tracking-tight text-slate-900 leading-none">
                Twiggy
              </div>
              <div className="text-[10px] font-semibold text-[#FC8019] mt-0.5">
                MCP · {user.city}
              </div>
            </div>
          </div>

          <nav className="flex lg:flex-col gap-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`px-3 py-2 rounded-xl flex items-center gap-2.5 text-xs font-semibold transition cursor-pointer ${
                  tab === item.id
                    ? 'bg-orange-50 text-[#C85A00]'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {item.icon}
                <span className="hidden md:inline">{item.label}</span>
                {item.badge && (
                  <span className="ml-auto px-1.5 py-0.5 rounded-full bg-[#FC8019] text-white text-[10px] font-bold">
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>

        {/* Profile pill & mobile cart toggle */}
        <div className="flex lg:flex-col items-center lg:items-stretch gap-2">
          <button
            onClick={() => setShowMobileCart(true)}
            className="lg:hidden relative p-2 rounded-xl bg-orange-50 text-[#C85A00] cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4" />
            {cart && cart.item_count > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#FC8019] text-white text-[9px] font-bold flex items-center justify-center">
                {cart.item_count}
              </span>
            )}
          </button>

          <button
            onClick={() => setShowProfile(true)}
            className="p-2 lg:p-3 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-left transition cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-orange-100 text-[#C85A00] font-bold text-xs flex items-center justify-center shrink-0">
                {user.name.slice(0, 1).toUpperCase()}
              </div>
              <div className="hidden lg:block min-w-0">
                <div className="text-xs font-bold text-slate-900 truncate">{user.name}</div>
                <div className="text-[10px] text-slate-500 capitalize flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-600" />
                  {user.diet} · ₹{user.default_budget}
                </div>
              </div>
            </div>
            {user.allergens.length > 0 && (
              <div className="hidden lg:flex flex-wrap gap-1 mt-2">
                {user.allergens.map((a) => (
                  <span
                    key={a}
                    className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 text-[9px] font-semibold"
                  >
                    no {a}
                  </span>
                ))}
              </div>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 min-h-0">
        {tab === 'chat' && (
          <ChatPanel
            user={user}
            suggestions={suggestions}
            onCartChange={setCart}
            onOrderUpdated={handleOrderUpdated}
          />
        )}
        {tab === 'browse' && <BrowsePanel user={user} onCartChange={setCart} />}
        {tab === 'orders' && (
          <OrdersPanel
            orders={orders}
            onRefresh={() => void refreshData()}
            onOrderUpdated={handleOrderUpdated}
          />
        )}
        {tab === 'group' && (
          <GroupOrderPanel
            user={user}
            initialCode={groupCodeParam}
            onCartChange={setCart}
          />
        )}
      </main>

      {/* Persistent Live Cart Sidebar (Desktop) */}
      <aside className="hidden lg:block lg:w-80 xl:w-[340px] shrink-0 min-h-0">
        <CartPanel
          cart={cart}
          user={user}
          onCartChange={setCart}
          onOrderPlaced={(o) => {
            handleOrderUpdated(o);
            setTab('orders');
          }}
        />
      </aside>

      {/* Mobile Cart Drawer */}
      {showMobileCart && (
        <div className="fixed inset-0 z-50 lg:hidden bg-slate-900/40 flex justify-end">
          <div className="w-80 max-w-[92vw] h-full bg-white shadow-2xl flex flex-col">
            <div className="p-2 flex justify-end border-b border-slate-100">
              <button
                onClick={() => setShowMobileCart(false)}
                className="px-3 py-1 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <CartPanel
                cart={cart}
                user={user}
                onCartChange={setCart}
                onOrderPlaced={(o) => {
                  handleOrderUpdated(o);
                  setShowMobileCart(false);
                  setTab('orders');
                }}
              />
            </div>
          </div>
        </div>
      )}

      {showProfile && (
        <ProfileModal
          user={user}
          onClose={() => setShowProfile(false)}
          onUpdated={(u) => setUser(u)}
          onLogout={() => void handleLogout()}
        />
      )}
    </div>
  );
};
