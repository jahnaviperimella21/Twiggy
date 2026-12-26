import React, { useEffect } from 'react';
import { Clock, FastForward, Package, RefreshCw, XCircle } from 'lucide-react';
import { api, subscribeOrderStream } from '../api';
import type { Order } from '../types';

const STAGES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

interface Props {
  orders: Order[];
  onRefresh: () => void;
  onOrderUpdated: (order: Order) => void;
}

export const OrdersPanel: React.FC<Props> = ({ orders, onRefresh, onOrderUpdated }) => {
  // Subscribe to live SSE streams for any active order
  useEffect(() => {
    const active = orders.filter((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED');
    const unsubs = active.map((o) => subscribeOrderStream(o.id, onOrderUpdated));
    return () => unsubs.forEach((u) => u());
  }, [orders.map((o) => `${o.id}:${o.status}`).join(',')]);

  const handleCancel = async (orderId: string) => {
    try {
      const updated = await api.cancelOrder(orderId, 'Cancelled from orders panel');
      onOrderUpdated(updated);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Cannot cancel order');
    }
  };

  const handleAdvance = async (orderId: string) => {
    try {
      const updated = await api.advanceOrder(orderId);
      onOrderUpdated(updated);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to advance');
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#F8F9FB]">
      <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Package className="w-4 h-4 text-[#FC8019]" />
          <h2 className="font-bold text-sm text-slate-900">Your Orders</h2>
        </div>
        <button
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4">
        {orders.length === 0 ? (
          <div className="text-center py-16 text-slate-400 text-sm">
            No orders yet. Ask Genie to order something delicious!
          </div>
        ) : (
          orders.map((o) => {
            const idx = STAGES.indexOf(o.status as (typeof STAGES)[number]);
            const canCancel = o.status === 'PLACED' || o.status === 'ACCEPTED' || o.status === 'PREPARING';
            const isActive = o.status !== 'DELIVERED' && o.status !== 'CANCELLED';

            return (
              <div
                key={o.id}
                className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-sm text-slate-900">{o.restaurant_name}</h3>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      {o.id} · {new Date(o.created_at).toLocaleString()}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                      o.status === 'CANCELLED'
                        ? 'bg-red-100 text-red-700'
                        : o.status === 'DELIVERED'
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-orange-100 text-[#C85A00]'
                    }`}
                  >
                    {o.status}
                  </span>
                </div>

                {o.status !== 'CANCELLED' && (
                  <div className="space-y-1.5">
                    <div className="flex gap-1">
                      {STAGES.map((st, i) => (
                        <div
                          key={st}
                          className={`h-1.5 flex-1 rounded-full transition-all ${
                            i <= idx ? 'bg-[#FC8019]' : 'bg-slate-200'
                          }`}
                        />
                      ))}
                    </div>
                    <div className="flex justify-between text-[9px] font-semibold text-slate-400">
                      {STAGES.map((st) => (
                        <span key={st}>{st.replace(/_/g, ' ')}</span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="text-xs text-slate-700 space-y-0.5">
                  {o.items.map((i) => (
                    <div key={i.dish_id} className="flex justify-between">
                      <span>
                        {i.quantity}× {i.name}
                      </span>
                      <span className="font-medium">₹{i.line_total}</span>
                    </div>
                  ))}
                  <div className="pt-1.5 mt-1.5 border-t border-slate-100 flex justify-between font-bold">
                    <span className="inline-flex items-center gap-1 text-slate-500 font-normal">
                      <Clock className="w-3 h-3" /> ETA ~{o.eta_minutes} mins
                    </span>
                    <span>Total ₹{o.total.toFixed(2)}</span>
                  </div>
                </div>

                {isActive && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      onClick={() => void handleAdvance(o.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-orange-50 hover:bg-orange-100 text-[#C85A00] text-xs font-semibold cursor-pointer"
                    >
                      <FastForward className="w-3.5 h-3.5" /> Step Status
                    </button>
                    {canCancel && (
                      <button
                        onClick={() => void handleCancel(o.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Cancel
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
