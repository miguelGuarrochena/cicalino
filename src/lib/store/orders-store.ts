import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { OrderStatus, OrderView } from "@/lib/types";
import { ordersDemo } from "@/lib/mock";
import { storeKey } from "@/lib/demo";

export const ORDERS_KEY = storeKey("cicalino-pedidos");

interface OrdersState {
  pedidos: OrderView[];
  seeded: boolean;
  cargando: boolean;
  setPedidos: (orders: OrderView[]) => void;
  seedSiVacio: () => void;
  agregarPedido: (order: OrderView) => void;
  cambiarEstado: (id: string, status: OrderStatus) => void;
  setAlias: (id: string, alias: string | null) => void;
  setCargando: (cargando: boolean) => void;
}

const conTimestamp = (p: OrderView, status: OrderStatus): OrderView => {
  const ahora = new Date().toISOString();
  return {
    ...p,
    status: status,
    preparingAt:
      status === "en_preparacion" ? ahora : p.preparingAt,
    readyAt: status === "listo" ? ahora : p.readyAt,
    pickedUpAt: status === "retirado" ? ahora : p.pickedUpAt,
    cancelledAt: status === "cancelado" ? ahora : p.cancelledAt,
  };
};

export const useOrdersStore = create<OrdersState>()(
  persist(
    (set, get) => ({
      pedidos: [],
      seeded: false,
      cargando: false,

      setPedidos: (orders) => set({ pedidos: orders }),

      seedSiVacio: () => {
        if (get().seeded && get().pedidos.length > 0) return;
        set({ pedidos: ordersDemo(), seeded: true });
      },

      agregarPedido: (order) =>
        set((s) => ({ pedidos: [order, ...s.pedidos], seeded: true })),

      cambiarEstado: (id, status) =>
        set((s) => ({
          pedidos: s.pedidos.map((p) =>
            p.id === id ? conTimestamp(p, status) : p,
          ),
        })),

      setAlias: (id, alias) =>
        set((s) => ({
          pedidos: s.pedidos.map((p) => (p.id === id ? { ...p, alias } : p)),
        })),

      setCargando: (cargando) => set({ cargando }),
    }),
    {
      name: ORDERS_KEY,
      skipHydration: true,
      partialize: (s) => ({
        pedidos: s.pedidos,
        seeded: s.seeded,
      }),
    },
  ),
);

export const orderByToken = (
  orders: OrderView[],
  token: string,
): OrderView | undefined => orders.find((p) => p.qrToken === token);
