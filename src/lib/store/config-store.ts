import { create } from "zustand";
import { persist } from "zustand/middleware";
import { supabaseConfigured } from "@/lib/supabase/config";
import { storeKey } from "@/lib/demo";

import type { BusinessType } from "@/lib/types";
import type { BrandColorId } from "@/lib/customerBrand";
import type { PedidosModalidad } from "@/lib/modules";
import type { CocinaModo } from "@/lib/kitchen";
export type { BusinessType };
export type { PedidosModalidad };
export { BUSINESS_TYPE_LABEL, BUSINESS_TYPES } from "@/lib/types";

export type IdentificationMode = "pedido" | "nombre" | "mesa";

export interface EmployeeUI {
  id: string;
  name: string;
  rol: string;
  tienePin: boolean;
  usuarioId: string | null;
  email: string | null;
  /* Role of the linked login, when the owner can see it. "empleado" is a
   * waiter; "supervisor" a manager. null = no app access (or not visible). */
  accesoRol?: "empleado" | "supervisor" | null;
}

export type NewEmployeeInput = {
  name: string;
  rol?: string;
  pin?: string;
};

interface ConfigState {
  name: string;
  tipo: BusinessType;
  whatsapp: string;
  direccion: string;
  modo: IdentificationMode;
  pedidosModalidad: PedidosModalidad;
  /* Pedidos en modalidad Mesa, independiente del mostrador. */
  pedidosMesa: boolean;
  /* Mostrador QR: el pedido se paga antes de entrar al local. */
  mostradorQrPagoPrevio: boolean;
  cocinaModo: CocinaModo;
  tableCount: number;
  cutoffHour: number;
  reservaAbreMin: number;
  reservaCierraMin: number;
  diasCerrados: number[];
  moduloPedidos: boolean;
  moduloEspera: boolean;
  moduloPagos: boolean;
  logoUrl: string | null;
  colorMarca: BrandColorId | null;
  employees: EmployeeUI[];

  setCampo: (
    campo: "name" | "tipo" | "whatsapp" | "direccion",
    valor: string,
  ) => void;
  setModo: (mode: IdentificationMode) => void;
  setCantidadMesas: (n: number) => void;
  setHoraCorte: (n: number) => void;
  setReservaAbreMin: (n: number) => void;
  setReservaCierraMin: (n: number) => void;
  setDiasCerrados: (dias: number[]) => void;
  toggleDiaCerrado: (dia: number) => void;
  hydrate: (
    partial: Partial<
      Pick<
        ConfigState,
        | "name"
        | "tipo"
        | "whatsapp"
        | "direccion"
        | "modo"
        | "pedidosModalidad"
        | "pedidosMesa"
        | "mostradorQrPagoPrevio"
        | "cocinaModo"
        | "tableCount"
        | "cutoffHour"
        | "reservaAbreMin"
        | "reservaCierraMin"
        | "diasCerrados"
        | "moduloPedidos"
        | "moduloEspera"
        | "moduloPagos"
        | "logoUrl"
        | "colorMarca"
      >
    >,
  ) => void;
  setEmpleados: (list: EmployeeUI[]) => void;
  pushEmpleado: (emp: EmployeeUI) => void;
  agregarEmpleado: (data: NewEmployeeInput) => void;
  actualizarEmpleado: (
    id: string,
    campo: "name" | "rol",
    valor: string,
  ) => void;
  marcarPinEmpleado: (id: string, tienePin: boolean) => void;
  quitarEmpleado: (id: string) => void;
  branchConfigReady: boolean;
  setBranchConfigReady: (v: boolean) => void;
}

const clampMin = (n: number) =>
  Math.min(1439, Math.max(0, Math.floor(Number.isFinite(n) ? n : 0)));

/* En live, nombre/logo/color salen de la base. Un localStorage viejo guardaba
 * `name: ""` y al rehidratar pisaba el valor que acababa de traer el fetch:
 * Identidad del local quedaba vacía aunque el local ya tenía nombre. */
const FICHA_KEYS = [
  "name",
  "tipo",
  "whatsapp",
  "direccion",
  "logoUrl",
  "colorMarca",
] as const;

export const livePersistWithoutFicha = (
  persisted: Record<string, unknown>,
): Record<string, unknown> => {
  const next = { ...persisted };
  for (const k of FICHA_KEYS) delete next[k];
  return next;
};

const INICIAL = supabaseConfigured
  ? {
      name: "",
      tipo: "otro" as BusinessType,
      whatsapp: "",
      direccion: "",
      modo: "pedido" as IdentificationMode,
      pedidosModalidad: "mostrador" as PedidosModalidad,
      pedidosMesa: false,
      mostradorQrPagoPrevio: false,
      cocinaModo: "imprimir" as CocinaModo,
      tableCount: 10,
      cutoffHour: 6,
      reservaAbreMin: 660,
      reservaCierraMin: 1380,
      diasCerrados: [] as number[],
      moduloPedidos: true,
      moduloEspera: false,
      moduloPagos: false,
      logoUrl: null as string | null,
      colorMarca: null as BrandColorId | null,
      employees: [] as EmployeeUI[],
      branchConfigReady: false,
    }
  : {
      name: "La Esquina Centro",
      tipo: "panaderia" as BusinessType,
      whatsapp: "+54 9 341 555 1234",
      direccion: "Calle Falsa 742, Rosario",
      modo: "pedido" as IdentificationMode,
      pedidosModalidad: "mostrador" as PedidosModalidad,
      pedidosMesa: false,
      mostradorQrPagoPrevio: false,
      cocinaModo: "imprimir" as CocinaModo,
      tableCount: 10,
      cutoffHour: 6,
      reservaAbreMin: 660,
      reservaCierraMin: 1380,
      diasCerrados: [] as number[],
      moduloPedidos: true,
      moduloEspera: true,
      moduloPagos: true,
      logoUrl: null as string | null,
      colorMarca: null as BrandColorId | null,
      employees: [
        { id: "emp-demo-1", name: "Lucía", rol: "Mozo", tienePin: false },
        { id: "emp-demo-2", name: "Marcos", rol: "Cocina", tienePin: false },
      ] as EmployeeUI[],
      branchConfigReady: true,
    };

export const useConfigStore = create<ConfigState>()(
  persist(
    (set) => ({
      ...INICIAL,

      setCampo: (campo, valor) => set({ [campo]: valor } as Partial<ConfigState>),
      setModo: (mode) => set({ modo: mode }),
      setCantidadMesas: (n) => set({ tableCount: Math.max(1, n || 1) }),
      setHoraCorte: (n) =>
        set({ cutoffHour: Math.min(23, Math.max(0, Math.floor(n) || 0)) }),
      setReservaAbreMin: (n) => set({ reservaAbreMin: clampMin(n) }),
      setReservaCierraMin: (n) => set({ reservaCierraMin: clampMin(n) }),
      setDiasCerrados: (dias) =>
        set({
          diasCerrados: [
            ...new Set(
              dias.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
            ),
          ].slice(0, 6),
        }),
      toggleDiaCerrado: (dia) =>
        set((s) => {
          if (!Number.isInteger(dia) || dia < 0 || dia > 6) return s;
          const has = s.diasCerrados.includes(dia);
          if (!has && s.diasCerrados.length >= 6) return s;
          const diasCerrados = has
            ? s.diasCerrados.filter((d) => d !== dia)
            : [...s.diasCerrados, dia].sort((a, b) => a - b);
          return { diasCerrados };
        }),
      hydrate: (partial) => set({ ...partial, branchConfigReady: true }),
      setBranchConfigReady: (v) => set({ branchConfigReady: v }),
      setEmpleados: (list) => set({ employees: list }),
      pushEmpleado: (emp) => set((s) => ({ employees: [...s.employees, emp] })),

      agregarEmpleado: (data) =>
        set((s) => ({
          employees: [
            ...s.employees,
            {
              id: crypto.randomUUID(),
              name: data.name.trim(),
              rol: (data.rol ?? "").trim(),
              tienePin: Boolean((data.pin ?? "").trim()),
              usuarioId: null,
              email: null,
            },
          ],
        })),
      actualizarEmpleado: (id, campo, valor) =>
        set((s) => ({
          employees: s.employees.map((e) =>
            e.id === id ? { ...e, [campo]: valor } : e,
          ),
        })),
      marcarPinEmpleado: (id, tienePin) =>
        set((s) => ({
          employees: s.employees.map((e) =>
            e.id === id ? { ...e, tienePin } : e,
          ),
        })),
      quitarEmpleado: (id) =>
        set((s) => ({ employees: s.employees.filter((e) => e.id !== id) })),
    }),
    {
      name: storeKey("cicalino-config"),
      skipHydration: true,
      partialize: (s) => {
        const operacion = {
          modo: s.modo,
          pedidosModalidad: s.pedidosModalidad,
          pedidosMesa: s.pedidosMesa,
          mostradorQrPagoPrevio: s.mostradorQrPagoPrevio,
          cocinaModo: s.cocinaModo,
          tableCount: s.tableCount,
          cutoffHour: s.cutoffHour,
          reservaAbreMin: s.reservaAbreMin,
          reservaCierraMin: s.reservaCierraMin,
          diasCerrados: s.diasCerrados,
          moduloPedidos: s.moduloPedidos,
          moduloEspera: s.moduloEspera,
          moduloPagos: s.moduloPagos,
          employees: s.employees,
        };
        if (supabaseConfigured) return operacion;
        return {
          ...operacion,
          name: s.name,
          tipo: s.tipo,
          whatsapp: s.whatsapp,
          direccion: s.direccion,
          logoUrl: s.logoUrl,
          colorMarca: s.colorMarca,
        };
      },
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Record<string, unknown>;
        const fromDisk = supabaseConfigured ? livePersistWithoutFicha(p) : p;
        return { ...current, ...fromDisk };
      },
    },
  ),
);

export const modeLabel = (mode: IdentificationMode): string => {
  return mode === "mesa" ? "Mesa" : mode === "pedido" ? "Pedido" : "Cliente";
};
