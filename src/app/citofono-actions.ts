"use server";

import { revalidatePath } from "next/cache";
import { createServerClient as createServiceClient } from "@/lib/supabase-server";
import { sendPushToProfiles } from "@/lib/push";
import { rememberVisitor } from "@/lib/visitantes";
import { randomInt, randomUUID } from "node:crypto";
import { QR_PREFIJO } from "@/lib/qr";
import { invitarResidente, organizacionDelUsuario } from "@/lib/invitaciones";
import {
  REQUEST_TIMEOUT_SECONDS,
  findActivePass,
  findPassByCodeOrToken,
  getPendingRequestsForResidents,
  getRequest,
  getResidentIdsForProfile,
  type AccessRequestRow,
  type VisitPassRow,
} from "@/lib/citofono";
import { normalizeRut } from "@/lib/rut";
import { endOfTodayUtc, startOfDayUtc, todayInChile } from "@/lib/fecha";
import { addVehicle, cancelLoan, lendSpot, removeVehicle } from "@/lib/parking";
import { esLimiteDeEnvio, fallo } from "@/lib/errores-servidor";
import { getSesion } from "@/lib/sesion";
import { esAdmin, puedePorteria } from "@/lib/permisos";

// ── Sesión ────────────────────────────────────────────────────────

async function getCtx() {
  const s = await getSesion();
  if (!s?.organizationId) return null;
  return {
    userId: s.user.id,
    name: s.fullName ?? s.user.email ?? "Usuario",
    role: s.role ?? "residente",
    buildingId: s.buildingId,
  };
}

// ── Lado conserje ─────────────────────────────────────────────────

/**
 * Lo de portería —ver pases, pedir y registrar autorizaciones— es del
 * conserje y del administrador. Un residente con sesión no puede usarlo:
 * vería quién tiene pase en otras unidades y podría mandarles avisos.
 */
async function getPorteriaCtx() {
  const ctx = await getCtx();
  if (!ctx || !puedePorteria(ctx.role)) return null;
  return ctx;
}

export interface PassCheck {
  hasPass: boolean;
  passId?: string;
  authorizedBy?: string;
  validUntil?: string;
  note?: string;
  /** false cuando la unidad no tiene ningún residente con cuenta */
  canRequest: boolean;
}

/**
 * Antes de registrar: ¿este visitante ya viene autorizado por la unidad?
 * Responde también si tiene sentido ofrecer "pedir autorización".
 */
export async function checkPassForVisitor(input: {
  residentId: string;
  visitorName: string;
  visitorRut?: string;
}): Promise<PassCheck> {
  const ctx = await getPorteriaCtx();
  if (!ctx?.buildingId) return { hasPass: false, canRequest: false };

  const db = createServiceClient();
  const { count } = await db
    .from("resident_members")
    .select("id", { count: "exact", head: true })
    .eq("resident_id", input.residentId);

  const canRequest = (count ?? 0) > 0;

  const pass = await findActivePass(
    ctx.buildingId,
    input.residentId,
    input.visitorName,
    input.visitorRut
  );
  if (!pass) return { hasPass: false, canRequest };

  return {
    hasPass: true,
    passId: pass.id,
    authorizedBy: pass.created_by_name ?? "la unidad",
    validUntil: pass.valid_until,
    note: pass.note ?? undefined,
    canRequest,
  };
}

/**
 * Crea la solicitud y despierta a la unidad. El conserje se queda
 * mirando esta solicitud hasta que la respondan o se venza.
 */
export async function createAccessRequest(input: {
  residentId: string;
  unitCode: string;
  visitorName: string;
  visitorRut?: string;
  plate?: string;
  kind?: "visita" | "delivery" | "proveedor";
}): Promise<{ ok: boolean; requestId?: string; expiresAt?: string; error?: string }> {
  const ctx = await getPorteriaCtx();
  if (!ctx?.buildingId) return { ok: false, error: "No autenticado" };

  const db = createServiceClient();

  // La unidad tiene que ser de este edificio: si no, se podía mandar el
  // timbre del citófono a los residentes de otro condominio.
  const { data: unidad } = await db
    .from("residents")
    .select("id")
    .eq("id", input.residentId)
    .eq("building_id", ctx.buildingId)
    .maybeSingle();
  if (!unidad) return { ok: false, error: "Esa unidad no es de este edificio" };

  const expiresAt = new Date(Date.now() + REQUEST_TIMEOUT_SECONDS * 1000).toISOString();

  const { data, error } = await db
    .from("access_requests")
    .insert({
      building_id: ctx.buildingId,
      resident_id: input.residentId,
      unit_code: input.unitCode,
      visitor_name: input.visitorName,
      visitor_rut: input.visitorRut ?? null,
      plate: input.plate ?? null,
      kind: input.kind ?? "visita",
      requested_by: ctx.name,
      expires_at: expiresAt,
    })
    .select("id")
    .single();

  if (error || !data) return { ok: false, error: error?.message ?? "No se pudo crear la solicitud" };

  // Avisar a todas las cuentas de esa unidad
  const { data: members } = await db
    .from("resident_members")
    .select("profile_id")
    .eq("resident_id", input.residentId);

  const profileIds = (members ?? []).map((m) => m.profile_id);
  await sendPushToProfiles(profileIds, {
    title: `${input.visitorName} está en portería`,
    body: `${input.unitCode} · pide autorización para subir.`,
    url: "/residente",
    tag: `req-${data.id}`,
    requireInteraction: true,
    // Se responde desde la misma alerta, sin abrir la app (en Android; en
    // el iPhone el toque abre la app como siempre).
    actions: [
      { action: "aprobar", title: "Autorizar" },
      { action: "rechazar", title: "No autorizar" },
    ],
    requestId: data.id,
    visitante: input.visitorName,
    // Pasado el plazo la visita ya no está esperando: no sirve que llegue tarde.
    ttl: REQUEST_TIMEOUT_SECONDS + 30,
  });

  return { ok: true, requestId: data.id, expiresAt };
}

/** Marca el pase como ocupado cuando el visitante efectivamente entró. */
export async function consumePass(passId: string): Promise<{ ok: boolean }> {
  const ctx = await getPorteriaCtx();
  if (!ctx?.buildingId) return { ok: false };

  const db = createServiceClient();
  const { data: pass } = await db
    .from("visit_passes")
    .select("id, single_use, used_count, building_id, resident_id, visitor_name")
    .eq("id", passId)
    .maybeSingle();

  if (!pass || pass.building_id !== ctx.buildingId) return { ok: false };

  await db
    .from("visit_passes")
    .update({
      used_at: new Date().toISOString(),
      used_count: (pass.used_count ?? 0) + 1,
      status: pass.single_use ? "usado" : "activo",
    })
    .eq("id", passId);

  // Este es el otro camino por el que entra una visita ya autorizada: el
  // conserje la registra a mano y el sistema reconoce que traía pase. El
  // residente tiene que enterarse igual que si la hubieran escaneado.
  if (pass.resident_id) {
    // La unidad se pide aparte y no con un join: los tipos generados no traen
    // las relaciones y el anidado los deja en `never`.
    const { data: unidad } = await db
      .from("residents")
      .select("unit_code")
      .eq("id", pass.resident_id)
      .maybeSingle();

    await avisarLlegadaAlResidente({
      residentId: pass.resident_id,
      visitorName: pass.visitor_name,
      unitCode: unidad?.unit_code ?? null,
    });
  }

  return { ok: true };
}

/** El conserje consulta el estado mientras espera. */
export async function pollAccessRequest(
  requestId: string
): Promise<{ status: AccessRequestRow["status"]; respondedBy: string | null } | null> {
  const ctx = await getPorteriaCtx();
  if (!ctx?.buildingId) return null;

  const req = await getRequest(requestId);
  if (!req || req.building_id !== ctx.buildingId) return null;

  // Vencerla en el momento que corresponde, no cuando alguien pase a mirar
  if (req.status === "pendiente" && new Date(req.expires_at).getTime() < Date.now()) {
    const db = createServiceClient();
    const { data: cerradas } = await db
      .from("access_requests")
      .update({ status: "vencida" })
      .eq("id", requestId)
      .eq("status", "pendiente")
      .select("id");
    // Solo quien la cerró avisa: la portería consulta seguido y no puede
    // mandar el mismo aviso dos veces.
    if (cerradas?.length) {
      await cerrarAvisoCitofono(req.resident_id, requestId, {
        title: `${req.visitor_name} · sin respuesta`,
        body: "Nadie alcanzó a responder. Si lo esperabas, avisa a conserjería.",
      });
    }
    return { status: "vencida", respondedBy: null };
  }

  return { status: req.status, respondedBy: req.responded_by_name };
}

/**
 * Registra el ingreso de una visita que la unidad ya autorizó. Todo el
 * trabajo pasa en el servidor para que sea una sola operación: escribe
 * la bitácora, deja el rastro de quién autorizó y cierra la solicitud.
 */
export async function registerApprovedRequest(
  requestId: string
): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getPorteriaCtx();
  if (!ctx?.buildingId) return { ok: false, error: "No autenticado" };

  const req = await getRequest(requestId);
  if (!req || req.building_id !== ctx.buildingId) {
    return { ok: false, error: "La solicitud no existe" };
  }
  if (req.status !== "aprobada") {
    return { ok: false, error: "Esa visita ya no está autorizada" };
  }
  if (req.access_log_id) {
    return { ok: false, error: "El ingreso ya estaba registrado" };
  }

  const db = createServiceClient();
  const { data: row, error } = await db
    .from("access_log")
    .insert({
      building_id: ctx.buildingId,
      type: "in",
      who: req.visitor_name,
      context: req.kind === "visita" ? "Visita" : req.kind,
      unit: req.unit_code,
      plate: req.plate,
      rut: req.visitor_rut,
      recorded_by: ctx.name,
      request_id: req.id,
      authorized_by: `${req.responded_by_name ?? "La unidad"} · app`,
    })
    .select("id")
    .single();

  if (error || !row) return { ok: false, error: error?.message ?? "No se pudo registrar" };

  await db.from("access_requests").update({ access_log_id: row.id }).eq("id", req.id);

  if (req.visitor_rut) {
    try {
      await rememberVisitor({
        buildingId: ctx.buildingId,
        rut: req.visitor_rut,
        name: req.visitor_name,
        unit: req.unit_code,
      });
    } catch {
      /* el ingreso ya quedó registrado */
    }
  }

  return { ok: true };
}

/** Cancelar la espera (el visitante se fue, el conserje se arrepintió). */
export async function cancelAccessRequest(requestId: string): Promise<{ ok: boolean }> {
  const ctx = await getPorteriaCtx();
  if (!ctx?.buildingId) return { ok: false };

  const db = createServiceClient();
  const { data: cerradas } = await db
    .from("access_requests")
    .update({ status: "vencida" })
    .eq("id", requestId)
    .eq("building_id", ctx.buildingId)
    .eq("status", "pendiente")
    .select("resident_id, visitor_name");

  const req = cerradas?.[0];
  if (req) {
    await cerrarAvisoCitofono(req.resident_id, requestId, {
      title: `${req.visitor_name} ya no está esperando`,
      body: `La portería cerró el aviso a las ${horaChile()}.`,
    });
  }

  return { ok: true };
}

function horaChile(d: Date = new Date()) {
  return d.toLocaleTimeString("es-CL", {
    timeZone: "America/Santiago",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/**
 * La alerta del citófono se queda en pantalla hasta que alguien la toca. Si
 * la resolvió otro —tu pareja ya autorizó, la portería canceló, se acabó el
 * plazo—, en los demás teléfonos seguía diciendo "toca para responder".
 * Ahora se reemplaza en silencio (mismo `tag`) por cómo terminó.
 *
 * Quien respondió desde su teléfono no lo recibe: ahí la cierra la app o el
 * botón de la misma alerta. Un aviso que no sale no deshace nada.
 */
async function cerrarAvisoCitofono(
  residentId: string | null,
  requestId: string,
  aviso: { title: string; body: string },
  excepto?: string
) {
  if (!residentId) return;
  try {
    const db = createServiceClient();
    const { data: members } = await db
      .from("resident_members")
      .select("profile_id")
      .eq("resident_id", residentId);
    const ids = (members ?? []).map((m) => m.profile_id).filter((id) => id !== excepto);
    await sendPushToProfiles(ids, {
      ...aviso,
      url: "/residente",
      tag: `req-${requestId}`,
      silent: true,
      badge: false,
      ttl: 600,
    });
  } catch {
    /* la solicitud ya quedó resuelta */
  }
}

// ── Lado residente ────────────────────────────────────────────────

export async function respondAccessRequest(
  requestId: string,
  decision: "aprobada" | "rechazada"
): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getCtx();
  if (!ctx) return { ok: false, error: "No autenticado" };

  const mine = await getResidentIdsForProfile(ctx.userId);
  const myResidentIds = mine.map((m) => m.residentId);

  const req = await getRequest(requestId);
  if (!req) return { ok: false, error: "La solicitud ya no existe" };

  // Solo responde quien vive en esa unidad
  if (!req.resident_id || !myResidentIds.includes(req.resident_id)) {
    return { ok: false, error: "Esta solicitud no es de tu unidad" };
  }
  if (req.status !== "pendiente") {
    return { ok: false, error: "Esta solicitud ya fue respondida" };
  }

  const db = createServiceClient();
  const { error } = await db
    .from("access_requests")
    .update({
      status: decision,
      responded_at: new Date().toISOString(),
      responded_by: ctx.userId,
      responded_by_name: ctx.name,
    })
    .eq("id", requestId)
    .eq("status", "pendiente");

  if (error) return { ok: false, error: await fallo("respondAccessRequest", error) };

  await cerrarAvisoCitofono(
    req.resident_id,
    requestId,
    decision === "aprobada"
      ? { title: `${req.visitor_name} · autorizado`, body: `Lo autorizó ${ctx.name} a las ${horaChile()}.` }
      : { title: `${req.visitor_name} · no autorizado`, body: `${ctx.name} respondió que no a las ${horaChile()}.` },
    ctx.userId
  );
  return { ok: true };
}

/** La app del residente pregunta si tiene alguien esperando abajo. */
export async function getMyPendingRequests(): Promise<AccessRequestRow[]> {
  const ctx = await getCtx();
  if (!ctx) return [];
  const mine = await getResidentIdsForProfile(ctx.userId);
  return getPendingRequestsForResidents(mine.map((m) => m.residentId));
}

// ── Pases anticipados (los crea el residente) ────────────────────

export async function createVisitPass(input: {
  residentId: string;
  visitorName: string;
  visitorRut?: string;
  plate?: string;
  note?: string;
  /** Horas de vigencia desde ahora. Por defecto, hasta el fin del día. */
  hours?: number;
  singleUse?: boolean;
}): Promise<{ ok: boolean; pass?: VisitPassRow; error?: string }> {
  const ctx = await getCtx();
  if (!ctx) return { ok: false, error: "No autenticado" };

  const mine = await getResidentIdsForProfile(ctx.userId);
  if (!mine.some((m) => m.residentId === input.residentId)) {
    return { ok: false, error: "No puedes crear pases para otra unidad" };
  }
  if (!input.visitorName.trim()) {
    return { ok: false, error: "Falta el nombre de la visita" };
  }
  // El pase se valida contra el documento que la persona presenta en
  // portería: sin RUT no hay forma de confirmar que es quien dices.
  if (normalizeRut(input.visitorRut ?? "").length < 7) {
    return { ok: false, error: "Necesitas el RUT de tu visita para dejar el pase" };
  }

  const validUntil = input.hours
    ? new Date(Date.now() + input.hours * 3600 * 1000)
    : endOfTodayUtc();

  const db = createServiceClient();
  const { data: building } = await db
    .from("residents")
    .select("building_id")
    .eq("id", input.residentId)
    .single();

  // El pase se presenta de tres formas: RUT, QR y código dictado. El token
  // es opaco y el código son seis dígitos, únicos entre los pases vigentes
  // del edificio — de ahí el reintento si dos residentes sacan el mismo.
  const base = {
    building_id: building!.building_id,
    resident_id: input.residentId,
    created_by: ctx.userId,
    created_by_name: ctx.name,
    visitor_name: input.visitorName.trim(),
    // El RUT se guarda normalizado: es la llave con la que el conserje
    // va a encontrar este pase cuando la persona llegue.
    visitor_rut: input.visitorRut?.trim() ? normalizeRut(input.visitorRut) : null,
    plate: input.plate?.trim() || null,
    note: input.note?.trim() || null,
    valid_until: validUntil.toISOString(),
    single_use: input.singleUse ?? true,
    token: randomUUID().replace(/-/g, ""),
  };

  for (let intento = 0; intento < 5; intento++) {
    const { data: pass, error } = await db
      .from("visit_passes")
      .insert({ ...base, code: String(randomInt(100_000, 1_000_000)) })
      .select()
      .single();

    if (!error && pass) return { ok: true, pass: pass as VisitPassRow };
    // 23505: el código ya está tomado por otro pase vigente. Se sortea otro.
    if (error?.code !== "23505") {
      return { ok: false, error: error?.message ?? "No se pudo guardar el pase" };
    }
  }

  return { ok: false, error: "No se pudo generar un código libre. Intenta de nuevo." };
}

export async function revokeVisitPass(passId: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getCtx();
  if (!ctx) return { ok: false, error: "No autenticado" };

  const mine = await getResidentIdsForProfile(ctx.userId);
  const db = createServiceClient();

  const { data: pass } = await db
    .from("visit_passes")
    .select("resident_id")
    .eq("id", passId)
    .maybeSingle();

  if (!pass || !mine.some((m) => m.residentId === pass.resident_id)) {
    return { ok: false, error: "Ese pase no es de tu unidad" };
  }

  await db.from("visit_passes").update({ status: "revocado" }).eq("id", passId);
  return { ok: true };
}

// ── Push ──────────────────────────────────────────────────────────

export async function savePushSubscription(input: {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getCtx();
  if (!ctx) return { ok: false, error: "No autenticado" };

  const db = createServiceClient();
  const { error } = await db
    .from("push_subscriptions")
    .upsert(
      {
        profile_id: ctx.userId,
        endpoint: input.endpoint,
        p256dh: input.p256dh,
        auth: input.auth,
        user_agent: input.userAgent ?? null,
      },
      { onConflict: "endpoint" }
    );

  if (error) return { ok: false, error: await fallo("savePushSubscription", error) };
  return { ok: true };
}

export async function sendTestPush(): Promise<{ ok: boolean; sent: number }> {
  const ctx = await getCtx();
  if (!ctx) return { ok: false, sent: 0 };
  const res = await sendPushToProfiles([ctx.userId], {
    title: "Portex está listo",
    body: "Te avisamos acá cuando alguien te busque en portería, llegue una encomienda o haya un aviso del edificio.",
    url: "/residente",
    tag: "test",
  });
  return { ok: true, sent: res.sent };
}

// ── Invitación de residentes al portal (la usa el admin) ─────────

export async function inviteResidentToPortal(input: {
  residentId: string;
  email: string;
}): Promise<{ ok: boolean; yaTenia?: boolean; error?: string }> {
  const ctx = await getCtx();
  if (!ctx || !esAdmin(ctx.role)) {
    return { ok: false, error: "Solo el administrador puede invitar residentes" };
  }
  if (!ctx.buildingId) return { ok: false, error: "Edificio no encontrado" };

  const organizationId = await organizacionDelUsuario(ctx.userId);
  return invitarResidente(ctx.buildingId, organizationId, input.residentId, input.email);
}

/**
 * Invitar a muchos de una vez.
 *
 * Va de a uno y con una pausa entre correos a propósito: el SMTP tiene un
 * límite por minuto y un edificio de 300 departamentos lo revienta en dos
 * segundos. Si uno falla, los demás siguen; al final se informa qué pasó con
 * cada uno, porque en un padrón importado de Excel siempre hay correos
 * escritos con espacios o con la arroba de más.
 */
export async function inviteResidentsBulk(input: {
  residentes: { id: string; email: string }[];
}): Promise<{
  ok: boolean;
  enviadas: number;
  yaTenian: number;
  fallidas: { unidad: string; email: string; error: string }[];
  /** Cuántos quedaron sin intentar porque se cortó a mitad de camino. */
  sinIntentar?: number;
  /** Por qué se cortó, si se cortó. */
  corte?: string;
  error?: string;
}> {
  const ctx = await getCtx();
  if (!ctx || !esAdmin(ctx.role)) {
    return { ok: false, enviadas: 0, yaTenian: 0, fallidas: [], error: "Solo el administrador puede invitar residentes" };
  }
  if (!ctx.buildingId) {
    return { ok: false, enviadas: 0, yaTenian: 0, fallidas: [], error: "Edificio no encontrado" };
  }

  const organizationId = await organizacionDelUsuario(ctx.userId);

  const db = createServiceClient();
  const { data: filas } = await db
    .from("residents")
    .select("id, unit_code")
    .eq("building_id", ctx.buildingId)
    .in("id", input.residentes.map((r) => r.id));

  const unidadPorId = new Map((filas ?? []).map((f) => [f.id, f.unit_code]));

  let enviadas = 0;
  let yaTenian = 0;
  let sinIntentar = 0;
  const fallidas: { unidad: string; email: string; error: string }[] = [];
  let corte: string | undefined;

  for (const [i, r] of input.residentes.entries()) {
    const unidad = unidadPorId.get(r.id) ?? "—";
    const res = await invitarResidente(ctx.buildingId, organizationId, r.id, r.email);

    if (!res.ok) {
      const motivo = res.error ?? "No se pudo invitar";

      // El proveedor de correo corta por cantidad y por hora. Seguir
      // intentando no manda ni uno más: solo llena la pantalla de 270 errores
      // iguales y deja al administrador sin saber en cuál quedó.
      // `esLimiteDeEnvio` reconoce el corte en el idioma de SMTP (421/450/452,
      // cuota diaria) y también el mensaje ya traducido que devuelve
      // `invitarPorCorreo`.
      if (esLimiteDeEnvio(motivo)) {
        sinIntentar = input.residentes.length - i;
        // El tope del proveedor es **por día**, no por minuto: decirle "en un
        // rato" al administrador lo deja apretando el botón contra una pared.
        corte =
          `Se alcanzó el límite diario de correos del proveedor. Salieron ${enviadas} y ` +
          `quedaron ${sinIntentar} sin invitar. Mañana vuelve a apretar el botón: sigue ` +
          `por donde iba y no le manda dos veces a nadie.`;
        break;
      }

      fallidas.push({ unidad, email: r.email, error: motivo });
    } else if (res.yaTenia) {
      yaTenian++;
    } else {
      enviadas++;
    }

    await new Promise((listo) => setTimeout(listo, 350));
  }

  revalidatePath("/admin/residentes");
  return { ok: true, enviadas, yaTenian, fallidas, sinIntentar, corte };
}


// ── Estacionamiento y autos del residente ─────────────────────────
//
// Todas estas acciones parten por preguntar a qué departamentos pertenece
// la sesión. El id del estacionamiento o del auto viaja desde el navegador,
// así que nunca alcanza para autorizar: lo que autoriza es el vínculo entre
// el perfil y la unidad, que vive en la base.

/** Los departamentos de la sesión, o null si no hay sesión de residente. */
async function getMisUnidades() {
  const ctx = await getCtx();
  if (!ctx?.buildingId) return null;

  const units = await getResidentIdsForProfile(ctx.userId);
  if (units.length === 0) return null;

  return {
    buildingId: ctx.buildingId,
    profileId: ctx.userId,
    residentIds: units.map((u) => u.residentId),
    unitCodes: units.map((u) => u.unitCode),
  };
}

/**
 * Presta el estacionamiento hasta el final del día indicado.
 *
 * La fecha llega como "YYYY-MM-DD" desde un input date: se guarda el último
 * instante de ese día en hora de Chile, que es lo que el residente entiende
 * por "hasta el domingo".
 */
export async function lendMyParkingSpot(
  spotId: string,
  untilDate: string
): Promise<{ ok: boolean; error?: string }> {
  const mias = await getMisUnidades();
  if (!mias) return { ok: false, error: "Tu cuenta no está ligada a un departamento" };

  if (!/^\d{4}-\d{2}-\d{2}$/.test(untilDate)) {
    return { ok: false, error: "Fecha inválida" };
  }
  if (untilDate < todayInChile()) {
    return { ok: false, error: "Esa fecha ya pasó" };
  }

  const finDelDia = startOfDayUtc(untilDate);
  const until = new Date(new Date(finDelDia).getTime() + 86_400_000 - 1).toISOString();

  const res = await lendSpot(mias.buildingId, spotId, mias.unitCodes, until, mias.profileId);
  if (res.ok) revalidatePath("/residente");
  return res;
}

export async function cancelMyParkingLoan(
  spotId: string
): Promise<{ ok: boolean; error?: string }> {
  const mias = await getMisUnidades();
  if (!mias) return { ok: false, error: "Tu cuenta no está ligada a un departamento" };

  const res = await cancelLoan(mias.buildingId, spotId, mias.unitCodes);
  if (res.ok) revalidatePath("/residente");
  return res;
}

export async function addMyVehicle(input: {
  residentId: string;
  plate: string;
  model?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const mias = await getMisUnidades();
  if (!mias) return { ok: false, error: "Tu cuenta no está ligada a un departamento" };
  if (!mias.residentIds.includes(input.residentId)) {
    return { ok: false, error: "Ese departamento no es tuyo" };
  }

  const res = await addVehicle(
    mias.buildingId,
    input.residentId,
    input.plate,
    input.model ?? null,
    mias.profileId
  );
  if (res.ok) revalidatePath("/residente");
  return res;
}

export async function removeMyVehicle(
  vehicleId: string
): Promise<{ ok: boolean; error?: string }> {
  const mias = await getMisUnidades();
  if (!mias) return { ok: false, error: "Tu cuenta no está ligada a un departamento" };

  const res = await removeVehicle(mias.buildingId, vehicleId, mias.residentIds);
  if (res.ok) revalidatePath("/residente");
  return res;
}


// ── Pase por QR o código (lado conserje) ─────────────────────────
//
// El residente deja el pase y su visita llega con el QR en el teléfono. El
// conserje lo escanea, o le pregunta los seis dígitos si la cámara no da.
// De ahí en adelante es un toque: la unidad ya autorizó.

export interface PassLookup {
  ok: boolean;
  error?: string;
  passId?: string;
  visitorName?: string;
  visitorRut?: string | null;
  plate?: string | null;
  note?: string | null;
  unitCode?: string;
  residentName?: string;
  authorizedBy?: string | null;
  validUntil?: string;
}

/** ¿Qué pase es este QR o este código? */
export async function lookupPass(entrada: string): Promise<PassLookup> {
  const ctx = await getCtx();
  if (!ctx?.buildingId) return { ok: false, error: "Sesión expirada" };
  if (!puedePorteria(ctx.role)) {
    return { ok: false, error: "Solo la portería puede validar pases" };
  }

  const found = await findPassByCodeOrToken(ctx.buildingId, entrada);
  if (!found) {
    return {
      ok: false,
      error: entrada.trim().toUpperCase().startsWith(QR_PREFIJO)
        ? "Ese QR no corresponde a un pase vigente de este edificio."
        : "No hay ningún pase vigente con ese código.",
    };
  }

  return {
    ok: true,
    passId: found.pass.id,
    visitorName: found.pass.visitor_name,
    visitorRut: found.pass.visitor_rut,
    plate: found.pass.plate,
    note: found.pass.note,
    unitCode: found.unitCode,
    residentName: found.residentName,
    authorizedBy: found.pass.created_by_name,
    validUntil: found.pass.valid_until,
  };
}

/**
 * Registra el ingreso de un pase escaneado. Va entero en el servidor para
 * que sea una sola operación: bitácora, rastro de quién autorizó, pase
 * consumido y padrón de recurrentes al día.
 */
/**
 * Le avisa al departamento que su visita llegó.
 *
 * Es la razón de ser del producto: hasta ahora el residente dejaba el pase
 * listo en la mañana y no se enteraba de nada más — tocaban la puerta sin
 * saber quién era ni desde cuándo estaba abajo. Cuando la portería aprueba en
 * el momento no hace falta, porque el residente acaba de responder el
 * citófono; hace falta justamente cuando el permiso se dio **antes**.
 *
 * Nunca hace fallar el registro del ingreso: si el aviso no sale, el visitante
 * igual entró y quedó en la bitácora.
 */
async function avisarLlegadaAlResidente(input: {
  residentId: string;
  visitorName: string;
  unitCode: string | null;
  autorizadaPor?: string | null;
}) {
  try {
    const db = createServiceClient();
    const { data: members } = await db
      .from("resident_members")
      .select("profile_id")
      .eq("resident_id", input.residentId);

    const profileIds = (members ?? []).map((m) => m.profile_id);
    if (profileIds.length === 0) return;

    const hora = new Date().toLocaleTimeString("es-CL", {
      timeZone: "America/Santiago",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

    await sendPushToProfiles(profileIds, {
      title: `Llegó ${input.visitorName}`,
      body: `Entró a portería a las ${hora}${input.unitCode ? ` · ${input.unitCode}` : ""}. Ya va subiendo.`,
      url: "/residente",
      // Sin `tag` fijo: dos visitas seguidas son dos avisos, no uno que pisa
      // al otro. Que llegó el técnico no borra que llegó tu hermana.
      tag: `llegada-${Date.now()}`,
      // Una hora: más tarde "ya va subiendo" deja de ser cierto.
      ttl: 3600,
      // No es urgente como el citófono: ya está autorizado, es un aviso.
      requireInteraction: false,
    });
  } catch {
    /* el ingreso ya quedó registrado */
  }
}

export async function registerPassEntry(
  passId: string
): Promise<{ ok: boolean; error?: string; visitorName?: string; unitCode?: string | null }> {
  const ctx = await getCtx();
  if (!ctx?.buildingId) return { ok: false, error: "Sesión expirada" };
  if (!puedePorteria(ctx.role)) {
    return { ok: false, error: "Solo la portería puede registrar ingresos" };
  }

  const db = createServiceClient();
  const { data } = await db
    .from("visit_passes")
    .select("*, residents!inner(id, unit_code, name)")
    .eq("id", passId)
    .eq("building_id", ctx.buildingId)
    .maybeSingle();

  if (!data) return { ok: false, error: "Ese pase no es de este edificio" };

  const pass = data as unknown as VisitPassRow & {
    residents: { id: string; unit_code: string; name: string };
  };

  if (pass.status !== "activo") return { ok: false, error: "Ese pase ya fue usado o anulado" };
  if (new Date(pass.valid_until).getTime() < Date.now()) {
    return { ok: false, error: "Ese pase ya venció" };
  }

  const { data: row, error } = await db
    .from("access_log")
    .insert({
      building_id: ctx.buildingId,
      type: "in",
      who: pass.visitor_name,
      context: "Visita",
      unit: pass.residents.unit_code,
      plate: pass.plate,
      rut: pass.visitor_rut,
      recorded_by: ctx.name,
      authorized_by: `Pase previo · ${pass.created_by_name ?? "la unidad"}`,
    })
    .select("id")
    .single();

  if (error || !row) return { ok: false, error: error?.message ?? "No se pudo registrar" };

  await db
    .from("visit_passes")
    .update({
      used_at: new Date().toISOString(),
      used_count: (pass.used_count ?? 0) + 1,
      status: pass.single_use ? "usado" : "activo",
    })
    .eq("id", pass.id);

  if (pass.visitor_rut) {
    try {
      await rememberVisitor({
        buildingId: ctx.buildingId,
        rut: pass.visitor_rut,
        name: pass.visitor_name,
        unit: pass.residents.unit_code,
      });
    } catch {
      /* el ingreso ya quedó registrado */
    }
  }

  await avisarLlegadaAlResidente({
    residentId: pass.residents.id,
    visitorName: pass.visitor_name,
    unitCode: pass.residents.unit_code,
  });

  revalidatePath("/conserje");
  return { ok: true, visitorName: pass.visitor_name, unitCode: pass.residents.unit_code };
}
