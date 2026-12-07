import "server-only";

import webpush from "web-push";
import { createServerClient } from "./supabase-server";

let configured = false;

function configure(): boolean {
  if (configured) return true;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return false;

  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT ?? "mailto:portex@teolabs.app",
    publicKey,
    privateKey
  );
  configured = true;
  return true;
}

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  requireInteraction?: boolean;
  /**
   * Si el aviso prende el punto rojo del ícono. Por defecto sí; un aviso que
   * cierra algo (la encomienda ya se retiró) no deja nada pendiente.
   */
  badge?: boolean;
  /**
   * Reemplaza en silencio a un aviso anterior con el mismo `tag`: no suena ni
   * vibra. Es para cerrar algo que ya se resolvió ("ya lo autorizó Ana") sin
   * volver a sobresaltar a nadie.
   */
  silent?: boolean;
  /**
   * Botones en la propia notificación (Android; el iPhone no los muestra y
   * queda el toque normal). Los atiende el service worker.
   */
  actions?: { action: string; title: string }[];
  /** La solicitud del citófono que responden esos botones. */
  requestId?: string;
  /** El nombre de la visita, para la confirmación después del botón. */
  visitante?: string;
  /**
   * Cuánto rato, en segundos, el servicio de push sigue intentando si el
   * teléfono no tiene señal. No viaja en el aviso. Por defecto 6 horas: una
   * encomienda o un corte de agua sirven igual aunque el teléfono vuelva a
   * conectarse más tarde. El citófono usa 2 minutos: después de eso la visita
   * ya no está esperando.
   */
  ttl?: number;
}

/** Ver `PushPayload.ttl`. */
const TTL_POR_DEFECTO = 6 * 3600;

/**
 * Envía la alerta a todos los dispositivos de esos residentes.
 * Las suscripciones muertas (410/404) se borran solas: si el residente
 * desinstaló la app, no tiene sentido guardarlas ni reintentar.
 */
export async function sendPushToProfiles(
  profileIds: string[],
  payload: PushPayload
): Promise<{ sent: number; failed: number }> {
  if (profileIds.length === 0 || !configure()) return { sent: 0, failed: 0 };
  const { ttl = TTL_POR_DEFECTO, ...aviso } = payload;

  const db = createServerClient();
  const { data: subs } = await db
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .in("profile_id", profileIds);

  if (!subs || subs.length === 0) return { sent: 0, failed: 0 };

  let sent = 0;
  let failed = 0;
  const dead: string[] = [];

  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: s.endpoint,
            keys: { p256dh: s.p256dh, auth: s.auth },
          },
          JSON.stringify(aviso),
          // Antes era 120 s para todo: un teléfono en el metro o en el
          // ascensor más de dos minutos perdía para siempre el aviso de la
          // encomienda.
          { TTL: ttl, urgency: "high" }
        );
        sent++;
      } catch (err) {
        failed++;
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) dead.push(s.id);
      }
    })
  );

  if (dead.length > 0) {
    await db.from("push_subscriptions").delete().in("id", dead);
  }

  return { sent, failed };
}
