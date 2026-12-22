import { demoMode } from "@/lib/demo";

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  "";

/* En la demo da false a propósito: es lo que hace que ningún hook ni acción
 * del panel llegue a la base. */
export const supabaseConfigured =
  !demoMode && Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
