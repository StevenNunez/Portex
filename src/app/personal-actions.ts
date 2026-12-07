"use server";

/**
 * El personal del edificio: fichas, turnos y la jornada del conserje
 * (llegada y fin de turno).
 */

import { revalidatePath } from "next/cache";
import { invitarPorCorreo } from "@/lib/invitacion-correo";
import { startOfTodayUtc, todayInChile } from "@/lib/fecha";
import {
  JORNADA_MAXIMA_HORAS,
  abrirJornada,
  cerrarJornada,
  findStaffByName,
  getOpenAttendance,
} from "@/lib/asistencia";
import { createServerClient as createServiceClient } from "@/lib/supabase-server";
import { fallo } from "@/lib/errores-servidor";
import { getSessionUser } from "@/lib/sesion";
import { NO_ADMIN } from "@/lib/permisos";
import { getAdminContext, getSessionContext } from "@/lib/contexto-acciones";

// ── Staff ─────────────────────────────────────────────────────────

export async function addStaffMember(input: {
  name: string;
  rut?: string;
  role?: string;
  contact?: string;
  email?: string;
}): Promise<{ ok: boolean; invited?: boolean; error?: string }> {
  const ctx = await getAdminContext();
  if (!ctx) return { ok: false, error: NO_ADMIN };
  if (!ctx.buildingId) return { ok: false, error: "Edificio no encontrado" };

  const db = createServiceClient();
  const { error } = await db.from("staff").insert({
    building_id: ctx.buildingId,
    name: input.name,
    rut: input.rut ?? null,
    role: input.role ?? "Conserje",
    contact: input.contact ?? null,
    email: input.email?.trim().toLowerCase() || null,
    active: true,
  });

  if (error) return { ok: false, error: await fallo("addStaffMember", error) };

  // If email provided, also send auth invite so they can log in
  if (input.email) {
    if (ctx.organizationId) {
      const res = await invitarPorCorreo({
        email: input.email,
        nombre: input.name,
        invitacion: {
          role: "conserje",
          organization_id: ctx.organizationId,
          full_name: input.name,
        },
      });
      if (res.estado === "error") {
        return { ok: true, invited: false, error: `Personal agregado, pero error al invitar: ${res.error}` };
      }
      // "Ya tiene cuenta" no es un fallo: el trabajador entra con la que usa
      // hoy, y `syncInvitedProfile` adopta esta ficha por el correo.
      return { ok: true, invited: res.estado !== "ya-tiene-cuenta" };
    }
  }

  return { ok: true, invited: false };
}

export async function updateStaffMember(
  id: string,
  input: {
    name: string;
    rut?: string;
    role?: string;
    contact?: string;
    email?: string;
    emergencyName?: string;
    emergencyPhone?: string;
  }
): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getAdminContext();
  if (!ctx) return { ok: false, error: NO_ADMIN };
  if (!ctx.buildingId) return { ok: false, error: "Edificio no encontrado" };

  const db = createServiceClient();
  const { error } = await db
    .from("staff")
    .update({
      name: input.name,
      rut: input.rut ?? null,
      role: input.role ?? "Conserje",
      contact: input.contact ?? null,
      email: input.email?.trim().toLowerCase() || null,
      emergency_name: input.emergencyName?.trim() || null,
      emergency_phone: input.emergencyPhone?.trim() || null,
    })
    .eq("id", id)
    .eq("building_id", ctx.buildingId);

  if (error) return { ok: false, error: await fallo("updateStaffMember", error) };
  revalidatePath("/admin/personal");
  return { ok: true };
}

/**
 * La ficha del propio trabajador, para que la mantenga él.
 *
 * El administrador no puede andar persiguiendo a diez conserjes para saber si
 * cambiaron de teléfono. El que sabe es cada uno, y esto le deja corregir lo
 * suyo desde la pantalla de portería.
 *
 * Lo que **no** puede tocar: su nombre, su rol, su RUT. Eso es identidad
 * laboral y la mantiene quien administra; si un conserje pudiera cambiarse el
 * rol, la asistencia y los turnos dejarían de significar algo.
 */
export async function verMiFicha(): Promise<{
  id: string;
  name: string;
  role: string;
  contact: string | null;
  email: string | null;
  emergencyName: string | null;
  emergencyPhone: string | null;
} | null> {
  const user = await getSessionUser();
  if (!user) return null;

  const db = createServiceClient();
  const { data: propia, error } = await db
    .from("staff")
    .select("id, name, role, contact, email, emergency_name, emergency_phone")
    .eq("profile_id", user.id)
    .eq("active", true)
    .maybeSingle();

  if (error) return null;

  // Sin ficha ligada todavía: se busca una que lleve su correo y no tenga
  // dueño, y se adopta.
  //
  // Hace falta porque el vínculo se escribe al aceptar una invitación, y el
  // equipo que ya estaba trabajando cuando llegó esta versión nunca pasó por
  // ahí. Sin esto, en un edificio real **ningún** conserje actual podría ver
  // su ficha: solo los que entren de aquí en adelante.
  const data = propia ?? (await adoptarFichaPorCorreo(user.id, user.email));
  if (!data) return null;

  return {
    id: data.id,
    name: data.name,
    role: data.role,
    contact: data.contact,
    email: data.email,
    emergencyName: data.emergency_name,
    emergencyPhone: data.emergency_phone,
  };
}

/**
 * Busca una ficha de personal con este correo y sin dueño, y se la asigna a
 * la cuenta. Devuelve la ficha adoptada, o null si no había ninguna.
 */
async function adoptarFichaPorCorreo(userId: string, email?: string) {
  if (!email) return null;

  const db = createServiceClient();

  // Solo dentro del edificio de su propia organización: un correo repetido en
  // otro condominio no puede arrastrar la ficha de un tercero.
  const { data: profile } = await db
    .from("profiles")
    .select("organization_id")
    .eq("id", userId)
    .maybeSingle();

  if (!profile?.organization_id) return null;

  const { data: edificio } = await db
    .from("buildings")
    .select("id")
    .eq("organization_id", profile.organization_id)
    .limit(1)
    .maybeSingle();

  if (!edificio?.id) return null;

  const { data: adoptada } = await db
    .from("staff")
    .update({ profile_id: userId })
    .eq("building_id", edificio.id)
    .ilike("email", email)
    .is("profile_id", null)
    .eq("active", true)
    .select("id, name, role, contact, email, emergency_name, emergency_phone")
    .maybeSingle();

  return adoptada ?? null;
}

export async function guardarMiFicha(input: {
  contact?: string;
  emergencyName?: string;
  emergencyPhone?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "No autenticado" };

  const db = createServiceClient();
  // El filtro por `profile_id` es la autorización: solo se puede escribir la
  // fila que ya está ligada a esta cuenta. El id nunca viaja desde el cliente.
  const { error } = await db
    .from("staff")
    .update({
      contact: input.contact?.trim() || null,
      emergency_name: input.emergencyName?.trim() || null,
      emergency_phone: input.emergencyPhone?.trim() || null,
    })
    .eq("profile_id", user.id);

  if (error) return { ok: false, error: await fallo("guardarMiFicha", error) };
  revalidatePath("/conserje");
  revalidatePath("/admin/personal");
  return { ok: true };
}

export async function deactivateStaffMember(id: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getAdminContext();
  if (!ctx) return { ok: false, error: NO_ADMIN };
  if (!ctx.buildingId) return { ok: false, error: "Edificio no encontrado" };

  const db = createServiceClient();
  const { error } = await db
    .from("staff")
    .update({ active: false })
    .eq("id", id)
    .eq("building_id", ctx.buildingId);

  if (error) return { ok: false, error: await fallo("deactivateStaffMember", error) };
  return { ok: true };
}

// ── Shifts ────────────────────────────────────────────────────────

export async function addShift(input: {
  staffId: string;
  date: string;
  type: "mañana" | "tarde" | "noche";
  startTime: string;
  endTime: string;
  location?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getAdminContext();
  if (!ctx) return { ok: false, error: NO_ADMIN };
  if (!ctx.buildingId) return { ok: false, error: "Edificio no encontrado" };

  const db = createServiceClient();
  const { error } = await db.from("shifts").insert({
    building_id: ctx.buildingId,
    staff_id: input.staffId,
    date: input.date,
    type: input.type,
    start_time: input.startTime,
    end_time: input.endTime,
    location: input.location ?? null,
    status: "programado",
  });

  if (error) return { ok: false, error: await fallo("addShift", error) };
  return { ok: true };
}


// Registers the conserje's arrival for the day (once per day, idempotent).
// Marks the scheduled shift as active and logs the entry.
export async function registerConserjeArrival(): Promise<{ ok: boolean; alreadyRegistered?: boolean }> {
  const ctx = await getSessionContext();
  if (!ctx?.buildingId || ctx.role !== "conserje") return { ok: false };

  const db = createServiceClient();
  const staff = await findStaffByName(ctx.buildingId, ctx.staffName);

  // ¿Ya está en turno?
  //
  // Lo decide la jornada abierta, no la bitácora del día. Antes se miraba si
  // había un "Inicio de turno" hoy, y eso fallaba en los dos sentidos:
  //
  //  · El conserje terminaba su turno y volvía a entrar en la tarde: como ya
  //    figuraba un inicio de hoy, no se le abría jornada y trabajaba sin que
  //    se le contaran las horas ni apareciera "en turno".
  //  · El turno de noche cruzaba la medianoche, la tablet se reiniciaba a las
  //    00:30 y —para el reloj ya era otro día— quedaba un segundo "Inicio de
  //    turno" en la bitácora del mismo turno.
  //
  // Con la jornada como fuente de verdad, apagar y volver a entrar no
  // registra nada, y volver después de haber cerrado el turno sí abre uno
  // nuevo.
  if (staff) {
    const abierta = await getOpenAttendance(staff.id);
    // Una jornada de más de 16 horas es una salida que nadie marcó. Antes
    // también contaba como "ya está en turno": el conserje que se olvidó de
    // marcar en agosto seguía "en el edificio" en diciembre, y ninguna de sus
    // jornadas siguientes se registraba. Ahora se sigue de largo y
    // `abrirJornada` cierra la olvidada (con la nota a la vista del
    // administrador) y abre la de hoy.
    const horas = abierta ? (Date.now() - new Date(abierta.checked_in_at).getTime()) / 3_600_000 : 0;
    if (abierta && horas < JORNADA_MAXIMA_HORAS) return { ok: true, alreadyRegistered: true };
  } else {
    // Conserje sin ficha en `staff`: no hay jornada donde mirar, así que la
    // bitácora del día es lo único que evita registrar su llegada en cada
    // carga de la pantalla.
    const { data: existing } = await db
      .from("access_log")
      .select("id")
      .eq("building_id", ctx.buildingId)
      .eq("who", ctx.staffName)
      .eq("context", "Inicio de turno")
      .gte("recorded_at", startOfTodayUtc())
      .limit(1)
      .maybeSingle();

    if (existing) return { ok: true, alreadyRegistered: true };
  }

  await db.from("access_log").insert({
    building_id: ctx.buildingId,
    type: "in",
    who: ctx.staffName,
    context: "Inicio de turno",
    recorded_by: ctx.staffName,
  });

  // Abrir la jornada del conserje: sus horas se cuentan igual que las del
  // jardinero o la señora del aseo, y `abrirJornada` deja además el turno
  // programado marcado como activo.
  if (staff) {
    await abrirJornada({ buildingId: ctx.buildingId, staff, source: "sesion" });
  }

  return { ok: true, alreadyRegistered: false };
}

// Conserje marks end of shift — logs exit and marks shift as completed.
export async function endShift(): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getSessionContext();
  if (!ctx?.buildingId || ctx.role !== "conserje") return { ok: false, error: "No autorizado" };

  const db = createServiceClient();

  await db.from("access_log").insert({
    building_id: ctx.buildingId,
    type: "out",
    who: ctx.staffName,
    context: "Fin de turno",
    recorded_by: ctx.staffName,
  });

  // Cerrar la jornada abierta cierra también el turno programado. Antes esto
  // buscaba el turno por `new Date().toISOString()`, que es la fecha en UTC:
  // el conserje que terminaba después de las 20:00 dejaba su turno colgado
  // como activo porque para el servidor ya era mañana.
  const staff = await findStaffByName(ctx.buildingId, ctx.staffName);
  if (staff) {
    const abierta = await getOpenAttendance(staff.id);
    if (abierta) {
      await cerrarJornada({ buildingId: ctx.buildingId, abierta, source: "sesion" });
    } else {
      await db
        .from("shifts")
        .update({ status: "completado" })
        .eq("building_id", ctx.buildingId)
        .eq("staff_id", staff.id)
        .eq("date", todayInChile())
        .eq("status", "activo");
    }
  }

  return { ok: true };
}
