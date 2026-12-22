"use client";

import { newDemoToken, DEMO_BRANCH_ID } from "@/lib/demo";
import { useConfigStore } from "@/lib/store/config-store";
import { orderTransitionSources, type staffPaymentSchema } from "@/lib/schemas";
import type { CierreRow } from "@/lib/historial";
import type { ShiftDay, FloorTramo } from "@/lib/floorShift";
import type { OrderStatus } from "@/lib/types";
import {
  DEFAULT_PAYMENT_SETTINGS,
  previewPayment,
  type BillItem,
  type BillOrder,
  type BillPayment,
  type PaymentMethod,
  type PaymentSettings,
  type TableBill,
} from "@/lib/tableBill";
import type { TableEventView, TableQrView } from "@/lib/data/tables";
import type { z } from "zod";

/* Pagos y Turnos en la demo: lo que en una cuenta real resuelven las RPC de
 * split-payments.sql y mesa-asignacion-jornada.sql, acá en memoria. Dura lo
 * que dura la pestaña; recargar vuelve a los datos de ejemplo. */

type Outcome =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; reason: string };

const done: Outcome = { ok: true, data: {} };
const no = (reason: string): Outcome => ({ ok: false, reason });

const ago = (min: number): string =>
  new Date(Date.now() - min * 60_000).toISOString();
const now = (): string => new Date().toISOString();
const uid = (): string => crypto.randomUUID();

/* ---- Datos de ejemplo ---------------------------------------------------- */

type SeedOrder = {
  guest: number;
  min: number;
  status: OrderStatus;
  items: [name: string, price: number, qty?: number, note?: string][];
};
type SeedPayment = {
  guest: number;
  method: PaymentMethod;
  status: "pagado" | "pendiente";
  min: number;
  tipPercent?: 5 | 10 | 15;
};
type SeedTable = {
  table: number;
  openedMin: number;
  guests: string[];
  orders: SeedOrder[];
  payments?: SeedPayment[];
  calledMin?: number;
  closedMin?: number;
};

const SEED: SeedTable[] = [
  {
    table: 1,
    openedMin: 9,
    guests: ["Caro", "Nico"],
    orders: [
      {
        guest: 0,
        min: 2,
        status: "creado",
        items: [
          ["Hamburguesa completa", 13_200, 1, "sin cebolla"],
          ["Limonada", 4_800],
        ],
      },
      { guest: 1, min: 1, status: "creado", items: [["Milanesa napolitana", 15_500]] },
    ],
  },
  {
    table: 3,
    openedMin: 48,
    guests: ["Juan", "María"],
    orders: [
      {
        guest: 0,
        min: 40,
        status: "retirado",
        items: [
          ["Pizza muzzarella", 14_000],
          ["Cerveza tirada", 5_500, 2],
        ],
      },
      { guest: 1, min: 40, status: "retirado", items: [["Ensalada César", 11_900]] },
    ],
    payments: [
      { guest: 0, method: "mercado_pago", status: "pagado", min: 4, tipPercent: 10 },
      { guest: 1, method: "efectivo", status: "pendiente", min: 1 },
    ],
  },
  {
    table: 5,
    openedMin: 31,
    guests: ["Sofi", "Lauta", "Pili"],
    calledMin: 1,
    orders: [
      {
        guest: 0,
        min: 18,
        status: "en_preparacion",
        items: [["Papas con cheddar", 8_900], ["Limonada", 4_800, 3]],
      },
    ],
  },
  {
    table: 8,
    openedMin: 62,
    guests: ["Diego"],
    orders: [
      {
        guest: 0,
        min: 55,
        status: "retirado",
        items: [["Café con leche", 3_600], ["Tostado de jamón y queso", 7_400]],
      },
    ],
  },
  {
    table: 2,
    openedMin: 130,
    closedMin: 70,
    guests: ["Vale", "Tomás"],
    orders: [
      { guest: 0, min: 120, status: "retirado", items: [["Milanesa napolitana", 15_500]] },
      {
        guest: 1,
        min: 118,
        status: "retirado",
        items: [["Hamburguesa completa", 13_200], ["Cerveza tirada", 5_500]],
      },
    ],
    payments: [
      { guest: 0, method: "mercado_pago", status: "pagado", min: 74, tipPercent: 10 },
      { guest: 1, method: "tarjeta_debito", status: "pagado", min: 71 },
    ],
  },
  {
    table: 6,
    openedMin: 1_560,
    closedMin: 1_490,
    guests: ["Ana"],
    orders: [
      {
        guest: 0,
        min: 1_550,
        status: "retirado",
        items: [["Pizza muzzarella", 14_000], ["Flan con dulce de leche", 5_200]],
      },
    ],
    payments: [{ guest: 0, method: "efectivo", status: "pagado", min: 1_495 }],
  },
];

const recalc = (bill: TableBill): TableBill => {
  const alive = bill.orders.filter((o) => o.status !== "cancelado");
  const guests = bill.guests.map((g) => ({
    ...g,
    consumption: alive
      .flatMap((o) => o.items)
      .filter((i) => i.guestId === g.id)
      .reduce((s, i) => s + i.subtotal, 0),
  }));
  const consumption = guests.reduce((s, g) => s + g.consumption, 0);
  const active = bill.payments.filter((p) => p.status !== "cancelado");
  const paid = active.filter((p) => p.status === "pagado");
  const sum = (rows: BillPayment[], k: "base" | "tip" | "surcharge" | "total") =>
    rows.reduce((s, p) => s + p[k], 0);
  const tips = sum(active, "tip");
  const surcharges = sum(active, "surcharge");
  const totals = {
    consumption,
    tips,
    surcharges,
    total: consumption + tips + surcharges,
    paid: sum(paid, "total"),
    pendingConfirmation: sum(active, "total") - sum(paid, "total"),
    paidBase: sum(paid, "base"),
    committedBase: sum(active, "base"),
    committedParts: active
      .filter((p) => p.mode === "iguales")
      .reduce((s, p) => s + p.parts, 0),
    uncovered: Math.max(consumption - sum(paid, "base"), 0),
    available: Math.max(consumption - sum(active, "base"), 0),
  };

  /* Igual que en la base: paga y sin nada por anotar ni en cocina, se cierra
   * sola; con algo pendiente queda paga hasta que salga. */
  let session = bill.session;
  if (session.status !== "cerrada") {
    const covered = consumption > 0 && totals.uncovered === 0;
    const working = alive.some((o) => o.status === "creado" || o.status === "en_preparacion");
    session = {
      ...session,
      status: covered ? (working ? "pagada" : "cerrada") : "abierta",
      paidAt: covered ? (session.paidAt ?? now()) : null,
      closedAt: covered && !working ? now() : null,
    };
  }
  return { ...bill, guests, totals, session };
};

const buildBill = (s: SeedTable): TableBill => {
  const guests = s.guests.map((name) => ({
    id: uid(),
    name,
    joinedAt: ago(s.openedMin),
    consumption: 0,
  }));
  const at = (o: SeedOrder, from: OrderStatus[]) =>
    from.includes(o.status) ? ago(Math.max(o.min - 8, 0)) : null;
  const orders: BillOrder[] = s.orders.map((o) => ({
    id: uid(),
    guestId: guests[o.guest].id,
    status: o.status,
    createdAt: ago(o.min),
    readyAt: at(o, ["listo", "retirado"]),
    kitchenDoneAt: null,
    deliveredAt: at(o, ["retirado"]),
    cancelledAt: null,
    items: o.items.map(
      ([name, unitPrice, quantity = 1, note]): BillItem => ({
        id: uid(),
        guestId: guests[o.guest].id,
        productId: null,
        name,
        option: null,
        note: note ?? null,
        unitPrice,
        quantity,
        subtotal: unitPrice * quantity,
      }),
    ),
  }));
  const payments: BillPayment[] = (s.payments ?? []).map((p) => {
    const base = orders
      .flatMap((o) => o.items)
      .filter((i) => i.guestId === guests[p.guest].id)
      .reduce((sum, i) => sum + i.subtotal, 0);
    const tip = Math.round((base * (p.tipPercent ?? 0)) / 100);
    const paid = p.status === "pagado";
    return {
      id: uid(),
      guestId: guests[p.guest].id,
      payerName: guests[p.guest].name,
      mode: "consumo",
      parts: 1,
      base,
      tip,
      tipPercent: p.tipPercent ?? null,
      surcharge: 0,
      surchargePercent: 0,
      total: base + tip,
      method: p.method,
      status: p.status,
      createdBy: "comensal",
      confirmation: paid ? (p.method === "mercado_pago" ? "webhook" : "manual") : null,
      createdAt: ago(p.min),
      confirmedAt: paid ? ago(p.min) : null,
      cancelledAt: null,
      cancelReason: null,
      expiresAt: null,
      mpStatus: null,
    };
  });
  const bill = recalc({
    session: {
      id: uid(),
      branchId: DEMO_BRANCH_ID,
      tableId: null,
      tableNumber: s.table,
      status: "abierta",
      splitMode: payments.length ? "consumo" : null,
      parts: null,
      version: 1,
      openedAt: ago(s.openedMin),
      updatedAt: ago(1),
      paidAt: null,
      closedAt: null,
      closeReason: null,
      calledAt: s.calledMin == null ? null : ago(s.calledMin),
      ordersOpen: true,
      orderBlockReason: null,
      billState: "abierta",
      intent: null,
      requestedAt: null,
      requestedBy: null,
      fullPayerId: null,
      fullPayerName: null,
    },
    guests,
    orders,
    payments,
    totals: {} as TableBill["totals"],
  });
  return s.closedMin == null
    ? bill
    : { ...bill, session: { ...bill.session, paidAt: ago(s.closedMin), closedAt: ago(s.closedMin) } };
};

let bills: TableBill[] | null = null;
let qrs: TableQrView[] = [];
let settings: PaymentSettings = {
  ...DEFAULT_PAYMENT_SETTINGS,
  transfer: true,
  transferAlias: "la.esquina.demo",
  transferHolder: "La Esquina (demo)",
};
let assignments: ShiftDay["assignments"] | null = null;
let template: ShiftDay["template"] | null = null;
let turnosPiso: 1 | 2 = 1;

const all = (): TableBill[] => (bills ??= SEED.map(buildBill));

const listeners = new Set<() => void>();
export const subscribeDemoTables = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const changed = () => listeners.forEach((fn) => fn());

const edit = (id: string, fn: (b: TableBill) => TableBill): Outcome => {
  bills = all().map((b) => {
    if (b.session.id !== id) return b;
    const next = recalc(fn(b));
    return {
      ...next,
      session: { ...next.session, version: b.session.version + 1, updatedAt: now() },
    };
  });
  changed();
  return done;
};

/* ---- Cuentas ------------------------------------------------------------- */

export const demoBills = (): TableBill[] => all();

export const demoBill = (id: string): TableBill | null =>
  all().find((b) => b.session.id === id) ?? null;

export const demoClosings = (args: {
  desde: string;
  hasta: string;
  estado?: "todas" | "pagada" | "sin-cobrar";
  busqueda?: string;
  limite?: number;
  offset?: number;
}): { total: number; items: CierreRow[] } => {
  const from = new Date(args.desde).getTime();
  const to = new Date(args.hasta).getTime();
  const q = (args.busqueda ?? "").trim().toLowerCase();
  const rows = all()
    .filter((b) => b.session.closedAt)
    .map((b): CierreRow => {
      const paid = b.payments.filter((p) => p.status === "pagado");
      return {
        id: b.session.id,
        tableNumber: b.session.tableNumber,
        at: b.session.closedAt!,
        estado: b.totals.uncovered > 0 ? "sin-cobrar" : "pagada",
        consumo: b.totals.consumption,
        cobrado: b.totals.paid,
        motivo: b.session.closeReason,
        metodos: [...new Set(paid.map((p) => p.method))],
        comensales: b.guests.map((g) => g.name),
      };
    })
    .filter((r) => {
      const t = new Date(r.at).getTime();
      if (t < from || t >= to) return false;
      if (args.estado && args.estado !== "todas" && r.estado !== args.estado) return false;
      return (
        !q ||
        String(r.tableNumber) === q ||
        r.comensales.some((n) => n.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => b.at.localeCompare(a.at));
  const start = args.offset ?? 0;
  return { total: rows.length, items: rows.slice(start, start + (args.limite ?? 20)) };
};

export const demoHistory = (id: string): TableEventView[] => {
  const b = demoBill(id);
  if (!b) return [];
  const nameOf = (guestId: string | null) =>
    b.guests.find((g) => g.id === guestId)?.name ?? null;
  const rows: Omit<TableEventView, "id">[] = [];
  const add = (
    type: string,
    at: string | null | undefined,
    who: string | null = null,
    actor: TableEventView["actor"] = "personal",
    p?: BillPayment,
  ) => {
    if (at) rows.push({ type, at, who, actor, amount: p?.total ?? null, method: p?.method ?? null });
  };
  add("mesa_abierta", b.session.openedAt, b.guests[0]?.name, "comensal");
  for (const o of b.orders) {
    add("pedido_creado", o.createdAt, nameOf(o.guestId), "comensal");
    add("pedido_listo", o.readyAt);
    add("pedido_retirado", o.deliveredAt);
    add("pedido_cancelado", o.cancelledAt);
  }
  for (const p of b.payments) {
    if (p.createdBy === "personal") add("pago_registrado_pagado", p.createdAt, null, "personal", p);
    else {
      add("pago_creado", p.createdAt, p.payerName, "comensal", p);
      add(
        "pago_confirmado",
        p.confirmedAt,
        null,
        p.confirmation === "webhook" ? "mercado_pago" : "personal",
        p,
      );
    }
    add("pago_cancelado", p.cancelledAt, null, "personal", p);
  }
  add("mozo_llamado", b.session.calledAt, b.guests[0]?.name, "comensal");
  add("mesa_pagada", b.session.paidAt, null, "sistema");
  add("mesa_cerrada", b.session.closedAt, null, b.session.closeReason ? "personal" : "sistema");
  return rows
    .map((r, i) => ({ ...r, id: i + 1 }))
    .sort((x, y) => y.at.localeCompare(x.at) || y.id - x.id);
};

/* Sale de la mesa solo si el pedido estaba en un estado que lo permite, con la
 * misma tabla de transiciones que usa la base. */
export const demoOrderStatus = (
  id: string,
  to: OrderStatus,
): { ok: true } | { ok: false; reason: "ya-anotado" | "pagos-exceden" } => {
  const bill = all().find((b) => b.orders.some((o) => o.id === id));
  const order = bill?.orders.find((o) => o.id === id);
  if (!bill || !order || !orderTransitionSources(to).includes(order.status)) {
    return { ok: false, reason: "ya-anotado" };
  }
  if (to === "cancelado") {
    const cost = order.items.reduce((s, i) => s + i.subtotal, 0);
    if (bill.totals.consumption - cost < bill.totals.committedBase) {
      return { ok: false, reason: "pagos-exceden" };
    }
  }
  edit(bill.session.id, (b) => ({
    ...b,
    orders: b.orders.map((o) =>
      o.id !== id
        ? o
        : {
            ...o,
            status: to,
            readyAt: to === "listo" ? now() : o.readyAt,
            deliveredAt: to === "retirado" ? now() : o.deliveredAt,
            cancelledAt: to === "cancelado" ? now() : o.cancelledAt,
          },
    ),
  }));
  return { ok: true };
};

export const demoKitchenDone = (id: string): boolean => {
  const bill = all().find((b) =>
    b.orders.some((o) => o.id === id && o.status === "en_preparacion" && !o.kitchenDoneAt),
  );
  if (!bill) return false;
  edit(bill.session.id, (b) => ({
    ...b,
    orders: b.orders.map((o) => (o.id === id ? { ...o, kitchenDoneAt: now() } : o)),
  }));
  return true;
};

export const demoStaffPayment = (
  sessionId: string,
  v: z.output<typeof staffPaymentSchema>,
): Outcome => {
  const bill = demoBill(sessionId);
  if (!bill) return no("mesa-cerrada");
  const p = previewPayment(bill, v.guestId ?? null, v, settings, new Date(), "personal");
  if (!p.ok) return no(p.reason);
  if (p.total !== v.expectedTotal) return no("monto-cambio");
  const guest = bill.guests.find((g) => g.id === v.guestId);
  return edit(sessionId, (b) => ({
    ...b,
    payments: [
      ...b.payments,
      {
        id: uid(),
        guestId: v.guestId ?? null,
        payerName: guest?.name ?? v.payerName ?? "",
        mode: v.mode,
        parts: p.parts,
        base: p.base,
        tip: p.tip,
        tipPercent: v.tipPercent ?? null,
        surcharge: p.surcharge,
        surchargePercent: p.surchargePercent,
        total: p.total,
        method: v.method,
        status: v.confirmed ? "pagado" : "pendiente",
        createdBy: "personal",
        confirmation: v.confirmed ? "manual" : null,
        createdAt: now(),
        confirmedAt: v.confirmed ? now() : null,
        cancelledAt: null,
        cancelReason: null,
        expiresAt: null,
        mpStatus: null,
      },
    ],
  }));
};

const editPayment = (id: string, fn: (p: BillPayment) => BillPayment | string): Outcome => {
  const bill = all().find((b) => b.payments.some((p) => p.id === id));
  const payment = bill?.payments.find((p) => p.id === id);
  if (!bill || !payment) return no("error");
  const next = fn(payment);
  if (typeof next === "string") return no(next);
  return edit(bill.session.id, (b) => ({
    ...b,
    payments: b.payments.map((p) => (p.id === id ? next : p)),
  }));
};

/* ---- QR, medios de pago y turnos ------------------------------------------ */

export const demoQrs = (): TableQrView[] => {
  const n = useConfigStore.getState().tableCount;
  qrs = Array.from(
    { length: n },
    (_, i) =>
      qrs[i] ?? {
        id: `mesa-demo-${i + 1}`,
        number: i + 1,
        qrToken: newDemoToken(),
        generatedAt: ago(60 * 24 * 7),
        qrActive: true,
      },
  );
  return qrs;
};

export const demoSettings = (): PaymentSettings => settings;
export const saveDemoSettings = (next: PaymentSettings) => {
  settings = next;
};

const employeeName = (id: string): string =>
  useConfigStore.getState().employees.find((e) => e.id === id)?.name ?? "";

const businessWeekday = (): number => new Date().getDay() || 7;

const assign = (from: number, to: number, employeeId: string | null, tramo: FloorTramo) => {
  const rest = shiftRows().filter(
    (a) => a.tableNumber < from || a.tableNumber > to || (a.tramo ?? "manana") !== tramo,
  );
  const rows = employeeId
    ? Array.from({ length: to - from + 1 }, (_, i) => ({
        tableNumber: from + i,
        employeeId,
        employeeName: employeeName(employeeId),
        tramo,
      }))
    : [];
  assignments = [...rest, ...rows];
};

const shiftRows = (): ShiftDay["assignments"] => {
  if (!assignments) {
    const team = useConfigStore.getState().employees;
    assignments = team.length
      ? Array.from({ length: useConfigStore.getState().tableCount }, (_, i) => {
          const e = team[i < 5 ? 0 : team.length - 1];
          return { tableNumber: i + 1, employeeId: e.id, employeeName: e.name, tramo: "manana" as const };
        })
      : [];
  }
  return assignments;
};

const templateRows = (): ShiftDay["template"] => {
  if (!template) {
    const [a, b] = useConfigStore.getState().employees;
    template = a
      ? [1, 2, 3, 4, 5, 6, 7].flatMap((weekday) => [
          { id: uid(), weekday, employeeId: a.id, employeeName: a.name, from: 1, to: 5, tramo: "manana" as const },
          ...(b
            ? [{ id: uid(), weekday, employeeId: b.id, employeeName: b.name, from: 6, to: 10, tramo: "manana" as const }]
            : []),
        ])
      : [];
  }
  return template;
};

export const demoShift = (): ShiftDay => {
  const d = new Date();
  return {
    date: [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("-"),
    weekday: businessWeekday(),
    assignments: shiftRows(),
    template: templateRows(),
    turnosPiso,
  };
};

type TemplateInput = { dia?: number; empleado_id: string; desde: number; hasta: number };

const saveTemplate = (rows: TemplateInput[], tramo: FloorTramo, onlyDay?: number) => {
  template = [
    ...templateRows().filter(
      (r) =>
        (r.tramo ?? "manana") !== tramo || (onlyDay !== undefined && r.weekday !== onlyDay),
    ),
    ...rows.map((r) => ({
      id: uid(),
      weekday: r.dia ?? onlyDay ?? 1,
      employeeId: r.empleado_id,
      employeeName: employeeName(r.empleado_id),
      from: r.desde,
      to: r.hasta,
      tramo,
    })),
  ];
};

/* Mismos nombres y argumentos que las RPC: tables.ts y floorShift.ts las
 * mandan acá cuando no hay base. */
export const demoRpc = (fn: string, a: Record<string, unknown>): Outcome => {
  const tramo = (a.p_tramo ?? "manana") as FloorTramo;
  const employee = (a.p_empleado as string | null) ?? null;
  switch (fn) {
    case "confirmar_pago_mesa":
      return editPayment(a.p_pago as string, (p) => {
        if (p.status !== "pendiente") return "no-pendiente";
        if (p.total !== a.p_monto_esperado) return "monto-cambio";
        return { ...p, status: "pagado", confirmation: "manual", confirmedAt: now() };
      });
    case "cancelar_pago_mesa":
      return editPayment(a.p_pago as string, (p) =>
        p.method === "mercado_pago" && p.status === "pagado"
          ? "mp-reembolso-externo"
          : {
              ...p,
              status: "cancelado",
              cancelledAt: now(),
              cancelReason: (a.p_motivo as string | null) ?? null,
            },
      );
    case "cerrar_mesa": {
      const bill = demoBill(a.p_sesion as string);
      if (!bill || bill.session.status === "cerrada") return no("mesa-cerrada");
      if (bill.payments.some((p) => p.status === "pendiente")) return no("pagos-pendientes");
      if (bill.totals.uncovered > 0 && !a.p_motivo) return no("motivo-requerido");
      return edit(bill.session.id, (b) => ({
        ...b,
        session: {
          ...b.session,
          status: "cerrada",
          closedAt: now(),
          closeReason: (a.p_motivo as string | null) ?? null,
        },
      }));
    }
    case "atender_llamado_mesa":
      return edit(a.p_sesion as string, (b) => ({
        ...b,
        session: { ...b.session, calledAt: null },
      }));
    case "set_mesas_qr": {
      const ids = a.p_ids as string[] | null;
      qrs = demoQrs().map((q) =>
        !ids || ids.includes(q.id) ? { ...q, qrActive: Boolean(a.p_activo) } : q,
      );
      return done;
    }
    case "regenerar_qr_mesa":
    case "regenerar_qr_mesas": {
      const ids = (a.p_mesas as string[] | undefined) ?? [a.p_mesa as string];
      qrs = demoQrs().map((q) =>
        ids.includes(q.id)
          ? { ...q, qrToken: newDemoToken(), generatedAt: now(), qrActive: true }
          : q,
      );
      return done;
    }
    case "mesa_jornada_asignar":
      assign(a.p_mesa as number, a.p_mesa as number, employee, tramo);
      break;
    case "mesa_jornada_asignar_rango":
      assign(a.p_desde as number, a.p_hasta as number, employee, tramo);
      break;
    case "mesa_local_set_turnos":
      turnosPiso = a.p_n === 2 ? 2 : 1;
      break;
    case "mesa_plantilla_guardar":
      saveTemplate(a.p_filas as TemplateInput[], tramo, a.p_dia as number);
      break;
    case "mesa_plantilla_guardar_semana":
      saveTemplate(a.p_filas as TemplateInput[], tramo);
      break;
    case "mesa_jornada_aplicar_plantilla": {
      const taken = new Set(
        a.p_forzar
          ? []
          : shiftRows().map((r) => `${r.tramo ?? "manana"}-${r.tableNumber}`),
      );
      if (a.p_forzar) assignments = [];
      for (const r of templateRows().filter((x) => x.weekday === businessWeekday())) {
        for (let n = r.from; n <= r.to; n += 1) {
          const t = r.tramo ?? "manana";
          if (!taken.has(`${t}-${n}`)) assign(n, n, r.employeeId, t);
        }
      }
      break;
    }
    default:
      return no("error");
  }
  changed();
  return done;
};
