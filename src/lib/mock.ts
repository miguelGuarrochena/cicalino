import type { OrdersFiltro, OrdersPage } from "@/lib/data/orders";
import type { OrderStatus, OrderView } from "@/lib/types";

export const ordersDemo = (): OrderView[] => {
  const ahora = Date.now();
  const iso = (msAtras: number) => new Date(ahora - msAtras).toISOString();
  const min = 60_000;

  return [
    {
      id: "1",
      reference: "42",
      alias: "Miguel",
      status: "creado",
      createdAt: iso(1 * min),
      preparingAt: null,
      readyAt: null,
      pickedUpAt: null,
      cancelledAt: null,
      qrToken: "de300000-0000-4000-8000-000000000101",
      employee: "Lucía",
    },
    {
      id: "2",
      reference: "Sofia",
      status: "creado",
      createdAt: iso(6 * min),
      preparingAt: null,
      readyAt: null,
      pickedUpAt: null,
      cancelledAt: null,
      qrToken: "de300000-0000-4000-8000-000000000102",
      employee: "Marcos",
    },
    {
      id: "3",
      reference: "41",
      status: "listo",
      createdAt: iso(12 * min),
      preparingAt: iso(10 * min),
      readyAt: iso(2 * min),
      pickedUpAt: null,
      cancelledAt: null,
      qrToken: "de300000-0000-4000-8000-000000000103",
      employee: "Lucía",
    },
    {
      id: "4",
      reference: "Martin",
      status: "retirado",
      createdAt: iso(20 * min),
      preparingAt: iso(18 * min),
      readyAt: iso(9 * min),
      pickedUpAt: iso(6 * min),
      cancelledAt: null,
      qrToken: "de300000-0000-4000-8000-000000000104",
      employee: "Marcos",
    },
    {
      id: "5",
      reference: "Ana",
      status: "cancelado",
      createdAt: iso(35 * min),
      preparingAt: null,
      readyAt: null,
      pickedUpAt: null,
      cancelledAt: iso(28 * min),
      qrToken: "de300000-0000-4000-8000-000000000105",
      employee: "Lucía",
    },
  ];
};

const URGENCY: Record<OrderStatus, number> = {
  listo: 0,
  creado: 1,
  en_preparacion: 1,
  pendiente_pago: 1,
  retirado: 2,
  cancelado: 3,
};

/* Filtro, búsqueda, orden y contadores de la demo. Mismo criterio que
 * pedidos_pagina en la base. */
export const demoOrdersPage = (
  orders: OrderView[],
  q: { filtro: OrdersFiltro; busqueda: string; pagina: number; tam: number },
): OrdersPage => {
  const matches = (o: OrderView, f: OrdersFiltro) =>
    f === "todos" ||
    o.status === f ||
    (f === "creado" && o.status === "en_preparacion");
  const count = (f: OrdersFiltro) => orders.filter((o) => matches(o, f)).length;
  const text = q.busqueda.trim().toLowerCase();
  const found = orders
    .filter(
      (o) =>
        matches(o, q.filtro) &&
        (o.reference.toLowerCase().includes(text) ||
          (o.alias ?? "").toLowerCase().includes(text)),
    )
    .sort(
      (a, b) =>
        URGENCY[a.status] - URGENCY[b.status] ||
        b.createdAt.localeCompare(a.createdAt),
    );
  const start = (q.pagina - 1) * q.tam;
  return {
    items: found.slice(start, start + q.tam),
    total: found.length,
    conteos: {
      todos: count("todos"),
      creado: count("creado"),
      listo: count("listo"),
      retirado: count("retirado"),
      cancelado: count("cancelado"),
    },
    proximoNumero:
      Math.max(0, ...orders.map((o) => (/^\d+$/.test(o.reference) ? Number(o.reference) : 0))) + 1,
  };
};
