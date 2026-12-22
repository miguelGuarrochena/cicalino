import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { sendBillingReminders } from "@/lib/server/billingReminders";
import { sweepSubscriptions } from "@/lib/server/subscriptionSweep";
import { serviceClosed } from "@/lib/closed";
import { createAdminSupabase } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const LOCK = "cobros";
const LOCK_SEGUNDOS = 300;

const igualSeguro = (a: string, b: string): boolean => {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
};

/* Este endpoint manda mails a clientes y cambia estados de suscripción, así
 * que la autorización es solo el bearer token.
 *
 * Antes alcanzaba con que llegara la cabecera `x-vercel-cron`, aunque
 * CRON_SECRET estuviera configurado. Vercel normalmente descarta las
 * cabeceras `x-vercel-*` entrantes, pero eso es un detalle de la plataforma,
 * no una garantía nuestra: no es donde queremos apoyar el control de acceso.
 *
 * Vercel Cron manda el header solo: cuando existe la variable de entorno
 * CRON_SECRET, incluye `Authorization: Bearer <CRON_SECRET>` en cada
 * invocación. Sin esa variable el endpoint queda cerrado a propósito. */
export const GET = async (req: Request) => {
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret) {
    console.error("cron/cobros: falta CRON_SECRET, no se ejecuta el job");
    return NextResponse.json(
      { ok: false, reason: "not-configured" },
      { status: 500 },
    );
  }

  const auth = req.headers.get("authorization") ?? "";
  if (!igualSeguro(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const admin = createAdminSupabase();
  if (!admin) {
    return NextResponse.json(
      { ok: false, reason: "not-configured" },
      { status: 500 },
    );
  }

  /* El lock evita que dos corridas solapadas manden los mails dos veces.
   * Fail-closed si la RPC falla: sin lock, un reintento de Vercel duplicaría
   * cobros/emails. El token de ownership evita que un retry suelte el lock
   * de otra corrida. */
  const { data: lockToken, error: lockErr } = await admin.rpc("tomar_cron_lock", {
    p_nombre: LOCK,
    p_segundos: LOCK_SEGUNDOS,
  });

  if (lockErr) {
    console.error(
      "cron/cobros: no se pudo tomar el lock, aborto. ¿Falta security-fixes-12?",
      lockErr.message,
    );
    return NextResponse.json(
      { ok: false, reason: "lock-unavailable" },
      { status: 503 },
    );
  }
  if (!lockToken) {
    return NextResponse.json({ ok: true, reason: "ya-corriendo", saltado: true });
  }

  try {
    /* Cerrado: ni estados de suscripción ni mails; sigue la limpieza. */
    const suscripciones = serviceClosed ? null : await sweepSubscriptions();
    const cobros = serviceClosed ? null : await sendBillingReminders();

    /* Mantenimiento diario. Ninguno puede depender de que alguien tenga una
     * pantalla abierta:
     *
     *  - Las reservas vencidas las barría el panel. Si el local cerraba con
     *    reservas activas, al otro día seguían figurando como activas.
     *  - Las mesas ocupadas tampoco se liberaban solas: el mapa amanecía
     *    lleno. El barrido deja el salón libre; no toca las reservas.
     *  - Las suscripciones push no las borraba nadie: la tabla solo crecía.
     *  - El paso a `en_preparacion` lo dispara el panel cada minuto; sin este
     *    barrido, la sucursal que tenga la tablet apagada dejaría pedidos
     *    colgados en `creado`. */
    const { data: reservas, error: errRes } = await admin.rpc(
      "expirar_reservas_vencidas",
    );
    if (errRes) console.error("cron/cobros: expirar reservas", errRes.message);

    const { data: mesasLibres, error: errMesas } = await admin.rpc(
      "liberar_mesas_jornada",
    );
    if (errMesas) {
      console.error("cron/cobros: liberar mesas jornada", errMesas.message);
    }

    const { data: enPreparacion, error: errPrep } = await admin.rpc(
      "marcar_en_preparacion_pendientes",
    );
    if (errPrep) {
      console.error("cron/cobros: en preparación", errPrep.message);
    }

    const { data: push, error: errPush } = await admin.rpc(
      "purgar_push_viejas",
      { p_dias: 3 },
    );
    if (errPush) console.error("cron/cobros: purgar push", errPush.message);

    return NextResponse.json({
      ...cobros,
      suscripciones,
      reservasExpiradas: reservas ?? null,
      mesasLiberadas: mesasLibres ?? null,
      enPreparacion: enPreparacion ?? null,
      pushPurgadas: push ?? null,
    });
  } finally {
    if (typeof lockToken === "string" && lockToken.length > 0) {
      const { error } = await admin.rpc("soltar_cron_lock", {
        p_nombre: LOCK,
        p_token: lockToken,
      });
      if (error) console.error("cron/cobros: no se pudo soltar el lock", error.message);
    }
  }
};
