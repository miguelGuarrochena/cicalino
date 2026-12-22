"use client";

import type { MenuCategoryView, MenuProductView } from "@/lib/data/menu";

/* La carta de la demo. En memoria: editarla se ve al instante y recargar la
 * devuelve a como estaba. */

const CARTA: Record<string, [name: string, price: number, description?: string][]> = {
  Entradas: [["Papas con cheddar", 8_900, "Con panceta y verdeo"]],
  Principales: [
    ["Hamburguesa completa", 13_200, "Doble carne, cheddar, lechuga y tomate"],
    ["Milanesa napolitana", 15_500, "Con papas fritas"],
    ["Pizza muzzarella", 14_000, "Ocho porciones"],
    ["Ensalada César", 11_900],
  ],
  Cafetería: [
    ["Café con leche", 3_600],
    ["Tostado de jamón y queso", 7_400],
  ],
  Bebidas: [
    ["Limonada", 4_800, "Con menta y jengibre"],
    ["Cerveza tirada", 5_500, "Pinta"],
  ],
  Postres: [["Flan con dulce de leche", 5_200]],
};

const same = (a: string | null, b: string | null) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

let categories: MenuCategoryView[] = Object.keys(CARTA).map((name, order) => ({
  id: `cat-demo-${order}`,
  name,
  active: true,
  order,
}));

let products: MenuProductView[] = Object.entries(CARTA).flatMap(([category, items]) =>
  items.map(([name, price, description], order) => ({
    id: `prod-demo-${category}-${order}`,
    name,
    description: description ?? null,
    category,
    price,
    cost: null,
    imageUrl: null,
    active: true,
    order,
    choice: null,
  })),
);

export const demoProducts = (): MenuProductView[] => products;
export const demoCategories = (): MenuCategoryView[] => categories;

export const saveDemoCategory = (
  input: Omit<MenuCategoryView, "id">,
  id?: string,
): MenuCategoryView | null => {
  if (categories.some((c) => c.id !== id && same(c.name, input.name))) return null;
  const previous = categories.find((c) => c.id === id);
  const next = { ...input, id: id ?? crypto.randomUUID() };
  categories = previous
    ? categories.map((c) => (c.id === id ? next : c))
    : [...categories, next];
  if (previous) {
    products = products.map((p) =>
      same(p.category, previous.name) ? { ...p, category: next.name } : p,
    );
  }
  return next;
};

export const deleteDemoCategory = (category: MenuCategoryView) => {
  categories = categories.filter((c) => c.id !== category.id);
  products = products.map((p) =>
    same(p.category, category.name) ? { ...p, category: null } : p,
  );
};

/* `choice` sin definir es "no la toques", igual que al guardar en la base. */
export const saveDemoProduct = (
  input: Omit<MenuProductView, "id" | "choice"> & { choice?: MenuProductView["choice"] },
  id?: string,
): MenuProductView => {
  const previous = products.find((p) => p.id === id);
  const next: MenuProductView = {
    ...input,
    id: id ?? crypto.randomUUID(),
    choice: input.choice === undefined ? (previous?.choice ?? null) : input.choice,
  };
  products = previous ? products.map((p) => (p.id === id ? next : p)) : [...products, next];
  if (next.category && !categories.some((c) => same(c.name, next.category))) {
    saveDemoCategory({ name: next.category, active: true, order: next.order });
  }
  return next;
};

export const deleteDemoProduct = (id: string) => {
  products = products.filter((p) => p.id !== id);
};
