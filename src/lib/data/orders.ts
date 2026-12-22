"use client";

import { createBrowserSupabase } from "@/lib/supabase/client";
import { businessDayStart, businessDayEnd, TZ_NEGOCIO } from "@/lib/businessDay";
import { useConfigStore } from "@/lib/store/config-store";
import { newOrderSchema, parseInput, orderTransitionSources } from "@/lib/schemas";
import { debounced, watchChannel } from "@/lib/realtime";
import { ok, fail, desdeSupabase, type DataResult } from "@/lib/data/result";
import { watchDemoTables } from "@/lib/data/demoWatch";
import { reportError, reportQueryError, reportWarning } from "@/lib/observability";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { OrderStatus, OrderView } from "@/lib/types";
import {
  kitchenSection,
  splitKitchenQueue,
  type KitchenQueueItem,
  type KitchenSection,
  type KitchenTicket,
} from "@/lib/kitchen";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isRealBranchId = (id: string | null): id is string =>
  !!id && UUID_RE.test(id);

type Row = {
  id: string;
  referencia: string;
  alias_cliente?: string | null;
  estado: OrderStatus;
  creado_en: string;
  en_preparacion_en: string | null;
  cocina_hecha_en?: string | null;
  listo_en: string | null;
  retirado_en: string | null;
  cancelado_en: string | null;
  visto_en: string | null;
  qr_token: string;
  avisos_activos?: boolean | null;
  empleados?: { nombre: string | null } | null;
  autoservicio?: boolean | null;
  mesa_numero?: number | null;
  confirmado_en?: string | null;
  total?: number | null;
  pago_metodo?: string | null;
  items?: { nombre: string; cantidad: number; opcion?: string | null; nota?: string | null }[] | null;
  flujo?: string | null;
  pago_caja_en?: string | null;
  pago_mp_pendiente?: boolean | null;
};

const mapRow = (r: Row): OrderView => ({
  id: r.id,
  reference: r.referencia,
  alias: r.alias_cliente ?? null,
  status: r.estado,
  createdAt: r.creado_en,
  preparingAt: r.en_preparacion_en,
  readyAt: r.listo_en,
  kitchenDoneAt: r.cocina_hecha_en ?? null,
  pickedUpAt: r.retirado_en,
  cancelledAt: r.cancelado_en,
  /* El pedido de la mesa no pasa por /p: el cliente lo sigue desde el QR de
   * la mesa, que tiene abierto desde que pagó. Para el mostrador eso cuenta
   * como "lo vio" (el aviso le llega a la pantalla). */
  seenAt: r.visto_en ?? (r.autoservicio ? (r.confirmado_en ?? null) : null),
  qrToken: r.qr_token,
  hasPush: Boolean(r.avisos_activos),
  employee: r.empleados?.nombre ?? null,
  selfService: Boolean(r.autoservicio),
  tableNumber: r.mesa_numero ?? null,
  confirmedAt: r.confirmado_en ?? null,
  total: r.total ?? null,
  paidMethod: r.pago_metodo ?? null,
  items: (r.items ?? []).map((i) => ({
    name: i.nombre,
    quantity: i.cantidad,
    option: i.opcion ?? null,
    note: i.nota ?? null,
  })),
  counterQr: r.flujo === "mostrador_qr",
  payAtCounterAt: r.pago_caja_en ?? null,
  mpPending: Boolean(r.pago_mp_pendiente),
});

const cutoffHour = (): number => useConfigStore.getState().cutoffHour;
/* El corte de la jornada, no los francos: un lunes cerrado arranca su
 * propio tramo (vacío). Lo de la última noche trabajada es historial. */
const diasCerrados = (): number[] => useConfigStore.getState().diasCerrados;
const startOfBusinessDay = (): string =>
  businessDayStart(cutoffHour(), new Date(), TZ_NEGOCIO, diasCerrados()).toISOString();
const endOfBusinessDay = (): string =>
  businessDayEnd(cutoffHour(), new Date(), TZ_NEGOCIO, diasCerrados()).toISOString();

export interface OrdersPage {
  items: OrderView[];
  /* Cuántos pedidos matchean el filtro y la búsqueda actuales. Manda la
   * paginación. */
  total: number;
  /* Cuántos hay bajo cada pestaña de filtro, sobre la jornada entera. Van con
   * la página porque el panel los muestra al lado de cada pestaña, y pedirlos
   * aparte serían dos idas por refresco. */
  conteos: {
    todos: number;
    creado: number;
    listo: number;
    retirado: number;
    cancelado: number;
  };
  proximoNumero: number;
}

export type OrdersFiltro =
  | "todos"
  | "creado"
  | "listo"
  | "retirado"
  | "cancelado";

/* Una página de pedidos de la jornada, con los contadores.
 *
 * Antes el panel se traía el día entero y filtraba, buscaba, ordenaba y
 * paginaba en el navegador. Andaba hasta que el día se hacía grande, y ahí
 * dejaba de andar sin avisar: la lectura estaba topeada en 1000 filas, así
 * que pasado eso la lista quedaba corta y los contadores mentían. */
export const fetchOrdersPage = async (
  branchId: string,
  opts: {
    filtro: OrdersFiltro;
    busqueda: string;
    pagina: number;
    tam: number;
  },
): Promise<DataResult<OrdersPage>> => {
  const supabase = createBrowserSupabase();
  if (!supabase) {
    return ok({
      items: [],
      total: 0,
      conteos: { todos: 0, creado: 0, listo: 0, retirado: 0, cancelado: 0 },
      proximoNumero: 1,
    });
  }

  const { data, error } = await supabase.rpc("pedidos_pagina", {
    p_local: branchId,
    /* Ignorado en el servidor: la jornada sale de locales.hora_corte.
     * Se manda igual porque la firma de PostgREST no cambió. */
    p_desde: startOfBusinessDay(),
    p_filtro: opts.filtro,
    p_busqueda: opts.busqueda,
    p_pagina: opts.pagina,
    p_tam: opts.tam,
  });

  if (error) {
    reportError("panel.pedidos.pagina", error, { branchId });
    return fail(desdeSupabase(error));
  }

  const res = data as {
    items: (Row & { empleado_nombre: string | null })[];
    total: number;
    conteos: OrdersPage["conteos"];
    proximoNumero: number;
  };

  return ok({
    items: (res.items ?? []).map((r) =>
      mapRow({ ...r, empleados: { nombre: r.empleado_nombre } }),
    ),
    total: res.total ?? 0,
    conteos: res.conteos,
    proximoNumero: res.proximoNumero ?? 1,
  });
};

/* Pasa a `en_preparacion` los pedidos de la sucursal que ya cumplieron el
 * minuto. La regla vive en la base (ver pedidos-en-preparacion.sql); acá solo
 * se la dispara.
 *
 * No devuelve nada útil para la UI: el cambio de estado llega igual por el
 * realtime de `pedidos` y por el propio refresco. Si falla, se ignora — es
 * mantenimiento, no una acción del usuario, y el barrido del cron lo alcanza
 * igual más tarde. */
const asItems = (raw: unknown): KitchenTicket["items"] => {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((i) => {
    if (!i || typeof i !== "object") return [];
    const row = i as { nombre?: unknown; cantidad?: unknown; opcion?: unknown; nota?: unknown };
    if (typeof row.nombre !== "string") return [];
    const quantity = Number(row.cantidad);
    if (!Number.isFinite(quantity)) return [];
    return [{
      name: row.nombre,
      quantity,
      option: typeof row.opcion === "string" && row.opcion ? row.opcion : null,
      note: typeof row.nota === "string" && row.nota ? row.nota : null,
    }];
  });
};

const asTableNumber = (raw: unknown): number | null => {
  const row = Array.isArray(raw) ? raw[0] : raw;
  if (!row || typeof row !== "object") return null;
  const n = Number((row as { mesa_numero?: unknown }).mesa_numero);
  return Number.isInteger(n) ? n : null;
};

const isKitchenStatus = (
  v: string,
): v is KitchenTicket["status"] =>
  v === "creado" || v === "en_preparacion" || v === "listo";

/* Lo que el mostrador ya mandó y cocina todavía no entregó al pase.
 * creado no entra: sigue en el mostrador. listo tampoco: el cliente ya
 * fue avisado. pendiente_pago no se cocina. */
export const fetchKitchenBoard = async (
  branchId: string,
): Promise<DataResult<KitchenTicket[]>> => {
  const supabase = createBrowserSupabase();
  if (!supabase) {
    return ok(
      (await import("@/lib/data/demoTables")).demoBills().flatMap((b) =>
        b.orders
          .filter((o) => o.status === "en_preparacion")
          .map((o) => ({
            id: o.id,
            reference: String(b.session.tableNumber),
            alias: b.guests.find((g) => g.id === o.guestId)?.name ?? null,
            status: "en_preparacion" as const,
            createdAt: o.createdAt,
            readyAt: o.readyAt,
            doneAt: o.kitchenDoneAt ?? null,
            tableNumber: b.session.tableNumber,
            items: o.items,
          })),
      ),
    );
  }
  const { data, error, status } = await supabase
    .from("pedidos")
    .select(
      "id, referencia, alias_cliente, estado, creado_en, listo_en, cocina_hecha_en, pedido_items(nombre, cantidad, opcion, nota), mesa_sesiones(mesa_numero)",
    )
    .eq("local_id", branchId)
    .eq("estado", "en_preparacion")
    .gte("creado_en", startOfBusinessDay())
    .order("creado_en", { ascending: true })
    .limit(80);
  if (error) {
    return fail(reportQueryError("panel.cocina.tablero", error, status, { branchId }));
  }
  const rows = (data ?? []) as {
    id: string;
    referencia: string;
    alias_cliente: string | null;
    estado: string;
    creado_en: string;
    listo_en: string | null;
    cocina_hecha_en: string | null;
    pedido_items: unknown;
    mesa_sesiones: unknown;
  }[];
  return ok(
    rows.flatMap((r) =>
      isKitchenStatus(r.estado)
        ? [
            {
              id: r.id,
              reference: r.referencia,
              alias: r.alias_cliente,
              status: r.estado,
              createdAt: r.creado_en,
              readyAt: r.listo_en,
              doneAt: r.cocina_hecha_en,
              tableNumber: asTableNumber(r.mesa_sesiones),
              items: asItems(r.pedido_items),
            },
          ]
        : [],
    ),
  );
};

/* Cocina terminó. El estado no cambia: el cliente sigue en preparación
 * hasta que el mostrador marca listo. */
export const markKitchenDone = async (id: string): Promise<OrderStatusResult> => {
  const supabase = createBrowserSupabase();
  if (!supabase) {
    return (await import("@/lib/data/demoTables")).demoKitchenDone(id)
      ? { ok: true }
      : { ok: false, reason: "ya-anotado" };
  }
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("pedidos")
    .update({ cocina_hecha_en: now })
    .eq("id", id)
    .eq("estado", "en_preparacion")
    .is("cocina_hecha_en", null)
    .select("id");
  if (error) {
    reportError("panel.cocina.hecha", error, { orderId: id });
    return orderStatusFail(error);
  }
  if (!data?.length) return { ok: false, reason: "ya-anotado" };
  return { ok: true };
};

const asFlow = (raw: unknown): string | null => {
  const row = Array.isArray(raw) ? raw[0] : raw;
  if (!row || typeof row !== "object") return null;
  const f = (row as { flujo?: unknown }).flujo;
  return typeof f === "string" && f ? f : null;
};

/* Lo mismo que el tablero de cocina, sin ítems: corre en todo el panel para
 * los globos de Cocina, Pagos y Pedidos. Cada comanda trae a qué sección
 * vuelve, según el flujo de su sesión. */
export const fetchKitchenQueue = async (
  branchId: string,
): Promise<DataResult<KitchenQueueItem[]>> => {
  const supabase = createBrowserSupabase();
  if (!supabase) return ok([]);
  const { data, error, status } = await supabase
    .from("pedidos")
    .select(
      "id, referencia, creado_en, cocina_hecha_en, autoservicio, sesion_id, mesa_sesiones(mesa_numero, flujo)",
    )
    .eq("local_id", branchId)
    .eq("estado", "en_preparacion")
    .gte("creado_en", startOfBusinessDay())
    .order("creado_en", { ascending: true })
    .limit(80);
  if (error) {
    /* Antes `panel.cocina.listas` (este mismo select). Un `Failed to fetch`
     * con status 0 es el wifi, no la consulta, y el poll lo repetía. */
    return fail(reportQueryError("panel.cocina.cola", error, status, { branchId }));
  }
  const rows = (data ?? []) as {
    id: string;
    referencia: string;
    creado_en: string;
    cocina_hecha_en: string | null;
    autoservicio: boolean | null;
    sesion_id: string | null;
    mesa_sesiones: unknown;
  }[];
  return ok(
    rows.map((r) => ({
      id: r.id,
      reference: r.referencia,
      createdAt: r.creado_en,
      doneAt: r.cocina_hecha_en,
      tableNumber: asTableNumber(r.mesa_sesiones),
      where: kitchenSection({
        sessionId: r.sesion_id,
        flow: asFlow(r.mesa_sesiones),
        selfService: Boolean(r.autoservicio),
      }),
    })),
  );
};

/* Las que cocina ya marcó hechas, la última arriba, para que su sección las
 * lleve. where: Pagos (flujo cuenta) o Pedidos (mostrador, QR y Mesa). */
export const fetchReadyForCounter = async (
  branchId: string,
): Promise<
  DataResult<
    {
      id: string;
      reference: string;
      readyAt: string | null;
      tableNumber: number | null;
      where: KitchenSection;
    }[]
  >
> => {
  const res = await fetchKitchenQueue(branchId);
  if (!res.ok) return res;
  return ok(
    splitKitchenQueue(res.data)
      .hechas.map((o) => ({
        id: o.id,
        reference: o.reference,
        readyAt: o.doneAt,
        tableNumber: o.tableNumber,
        where: o.where,
      }))
      .sort((a, b) => (b.readyAt ?? "").localeCompare(a.readyAt ?? "")),
  );
};

export const markInPreparation = async (branchId: string): Promise<void> => {
  const supabase = createBrowserSupabase();
  if (!supabase) return;
  const { error } = await supabase.rpc("marcar_en_preparacion_local", {
    p_local: branchId,
  });
  if (error) console.error("markInPreparation", error.message);
};

/* Lo mínimo para el aviso global: qué pedidos del mostrador siguen sin que
 * nadie los toque. Es una lectura chica a propósito — corre en todo el panel,
 * no solo en la pantalla de Pedidos, así que no se trae la página entera ni
 * los contadores. Los de la cuenta de la mesa (`sesion_id`) quedan afuera:
 * esos son de Pagos y ya avisan por su lado. Los de Pedidos en modalidad Mesa
 * (`autoservicio`) sí entran: ya pagos, son trabajo del mostrador. */
export const fetchPendingCounterOrders = async (
  branchId: string,
): Promise<DataResult<{ id: string; reference: string; createdAt: string }[]>> => {
  const supabase = createBrowserSupabase();
  if (!supabase) return ok([]);
  const { data, error, status } = await supabase
    .from("pedidos")
    .select("id, referencia, creado_en")
    .eq("local_id", branchId)
    .eq("estado", "creado")
    .or("sesion_id.is.null,autoservicio.eq.true")
    .gte("creado_en", startOfBusinessDay())
    .order("creado_en", { ascending: false })
    .limit(30);
  if (error) {
    return fail(reportQueryError("panel.pedidos.pendientes", error, status, { branchId }));
  }
  return ok(
    ((data as { id: string; referencia: string; creado_en: string }[] | null) ?? []).map(
      (r) => ({ id: r.id, reference: r.referencia, createdAt: r.creado_en }),
    ),
  );
};

/* ¿Ya hay un pedido abierto de hoy con este identificador?
 *
 * Solo para avisar: cuando el local escribe el identificador a mano, repetir
 * uno que sigue en el mostrador deja dos pedidos con el mismo rótulo y el
 * cliente equivocado se lleva el pedido del otro. No bloquea el alta —hay
 * locales que numeran por mesa y repiten a propósito—, así que la pantalla
 * avisa y deja seguir.
 *
 * Abierto es lo que todavía está en juego: retirado y cancelado ya no compiten
 * por el mismo rótulo. */
export const findOpenOrderWithReference = async (
  branchId: string,
  reference: string,
): Promise<boolean> => {
  const supabase = createBrowserSupabase();
  if (!supabase) return false;
  const { data, error } = await supabase
    .from("pedidos")
    .select("id")
    .eq("local_id", branchId)
    .eq("referencia", reference)
    .in("estado", ["creado", "en_preparacion", "listo"])
    .gte("creado_en", startOfBusinessDay())
    .limit(1);
  /* Si la consulta falla no se inventa un aviso: el alta sigue como siempre. */
  if (error) return false;
  return (data ?? []).length > 0;
};

export const fetchBranchName = async (
  branchId: string,
): Promise<string | null> => {
  const supabase = createBrowserSupabase();
  if (!supabase) return null;
  const { data } = await supabase
    .from("locales")
    .select("nombre")
    .eq("id", branchId)
    .single();
  return (data?.nombre as string | undefined) ?? null;
};

export const insertOrder = async (args: {
  branchId: string;
  /* null/omit → crear_pedido asigna el próximo número de la jornada. */
  reference?: string | null;
  employeeId?: string | null;
}): Promise<OrderView | null> => {
  const supabase = createBrowserSupabase();
  if (!supabase) return null;
  const v = parseInput(newOrderSchema, {
    ...args,
    reference: args.reference?.trim() ? args.reference.trim() : null,
  });
  if (!v.ok) {
    reportError("panel.pedidos.crear", v.error, { branchId: args.branchId });
    return null;
  }
  const { data, error } = await supabase.rpc("crear_pedido", {
    p_local: v.data.branchId,
    p_referencia: v.data.reference ?? null,
    p_empleado: v.data.employeeId ?? null,
    p_desde: startOfBusinessDay(),
    p_expira: endOfBusinessDay(),
  });
  if (error) {
    reportError("panel.pedidos.crear", error, { branchId: args.branchId });
    return null;
  }
  const res = data as {
    ok: boolean;
    reason?: string;
    pedido?: Row & { empleado_nombre?: string | null };
  };
  if (!res?.ok || !res.pedido) {
    reportError("panel.pedidos.crear", res?.reason ?? "crear_pedido falló", {
      branchId: args.branchId,
    });
    return null;
  }
  return mapRow({
    ...res.pedido,
    empleados: { nombre: res.pedido.empleado_nombre ?? null },
  });
};

/* ¿El cliente abrió el QR de este pedido, y cuándo?
 *
 * El panel cierra el modal cuando `visto_en` cambia respecto de cuando se
 * abrió el QR (alta nueva o “Ver QR”). Realtime a veces llega tarde o el
 * pedido no está en la página visible, así que con el modal abierto lo
 * consultamos en un intervalo corto. */
export const fetchOrderSeenAt = async (
  id: string,
): Promise<string | null> => {
  const supabase = createBrowserSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("pedidos")
    .select("visto_en")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    reportError("panel.pedidos.visto", error, { orderId: id });
    return null;
  }
  return (data as { visto_en: string | null } | null)?.visto_en ?? null;
};

export const fetchOrderSeen = async (id: string): Promise<boolean> =>
  Boolean(await fetchOrderSeenAt(id));

export type OrderStatusResult =
  | { ok: true }
  | { ok: false; reason: "pagos-exceden" | "ya-anotado" | "error" };

const orderStatusFail = (
  error: { hint?: string | null; message?: string } | null,
): OrderStatusResult => {
  const hint = `${error?.hint ?? ""} ${error?.message ?? ""}`;
  if (/pagos-exceden/i.test(hint)) return { ok: false, reason: "pagos-exceden" };
  return { ok: false, reason: "error" };
};

export const updateOrderStatus = async (
  id: string,
  estado: OrderStatus,
): Promise<OrderStatusResult> => {
  const supabase = createBrowserSupabase();
  if (!supabase) return (await import("@/lib/data/demoTables")).demoOrderStatus(id, estado);
  const desde = orderTransitionSources(estado);
  if (!desde.length) {
    reportWarning("panel.pedidos.estado", `sin origen válido hacia ${estado}`, {
      orderId: id,
    });
    return { ok: false, reason: "error" };
  }
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { estado: estado };
  if (estado === "en_preparacion") patch.en_preparacion_en = now;
  else if (estado === "listo") {
    patch.listo_en = now;
    patch.avisado_en = now;
  } else if (estado === "retirado") patch.retirado_en = now;
  else if (estado === "cancelado") patch.cancelado_en = now;

  const { data, error } = await supabase
    .from("pedidos")
    .update(patch)
    .eq("id", id)
    .in("estado", desde)
    .select("id");
  if (error) {
    reportError("panel.pedidos.estado", error, { orderId: id });
    return orderStatusFail(error);
  }
  if (!data?.length) {
    reportWarning(
      "panel.pedidos.estado",
      `el pedido ${id} ya no estaba en ${desde.join("|")}, no se pasó a ${estado}`,
      { orderId: id },
    );
    return { ok: false, reason: "ya-anotado" };
  }
  return { ok: true };
};

export const subscribeOrders = (
  branchId: string,
  onChange: () => void,
  /* El aviso global del panel escucha la misma tabla que la pantalla de
   * Pedidos. Con el mismo nombre de canal las dos suscripciones se pisan, así
   * que el que llega segundo pide el suyo, igual que hace Recepción. */
  channelSuffix = "",
): { unsubscribe: () => void; isHealthy: () => boolean } => {
  const supabase = createBrowserSupabase();
  if (!supabase) return watchDemoTables(onChange);

  const fire = debounced(onChange);
  let channel: RealtimeChannel | null = null;
  let watcher: { state: { healthy: boolean }; dispose: () => void } | null =
    null;
  let disposed = false;

  const connect = () => {
    if (disposed) return;
    if (channel) void supabase.removeChannel(channel);
    watcher?.dispose();
    channel = supabase.channel(`orders-${branchId}${channelSuffix}`).on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "pedidos",
        filter: `local_id=eq.${branchId}`,
      },
      fire,
    );
    watcher = watchChannel(channel, connect, fire);
  };

  connect();

  return {
    unsubscribe: () => {
      disposed = true;
      watcher?.dispose();
      if (channel) void supabase.removeChannel(channel);
    },
    isHealthy: () => watcher?.state.healthy ?? false,
  };
};
