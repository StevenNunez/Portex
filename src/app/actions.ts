"use server";

/**
 * Administración del edificio: residentes, estacionamientos, visitas
 * frecuentes y la carga masiva del padrón.
 */

import { revalidatePath } from "next/cache";
import { normalizeRut } from "@/lib/rut";
import { unidadDelPadron } from "@/lib/residentes";
import { releaseSession } from "@/lib/parking";
import { createServerClient as createServiceClient } from "@/lib/supabase-server";
import type { ParkingKind } from "@/lib/database.types";
import { fallo } from "@/lib/errores-servidor";
import { NO_ADMIN } from "@/lib/permisos";
import { getAdminContext } from "@/lib/contexto-acciones";

// ── Residents ────────────────────────────────────────────────────

export async function addResident(input: {
  unitCode: string;
  name: string;
  household?: string;
  rut?: string;
  contact?: string;
  /** Con este correo se le da acceso a la app. Sin correo no hay cuenta posible. */
  email?: string;
  status?: "activo" | "pendiente" | "inactivo";
}): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getAdminContext();
  if (!ctx) return { ok: false, error: NO_ADMIN };
  if (!ctx.buildingId) return { ok: false, error: "Edificio no encontrado" };

  const db = createServiceClient();
  const { error } = await db.from("residents").insert({
    building_id: ctx.buildingId,
    unit_code: input.unitCode,
    name: input.name,
    household: input.household ?? null,
    rut: input.rut ?? null,
    contact: input.contact ?? null,
    // Queda anotado para poder invitarlo; que esté acá no significa que ya se
    // le haya mandado nada — eso lo dice `invited_at`.
    invite_email: input.email?.trim().toLowerCase() || null,
    status: input.status ?? "activo",
    tags: [],
  });

  if (error) return { ok: false, error: await fallo("addResident", error) };
  return { ok: true };
}

// ── Estacionamientos ─────────────────────────────────────────────

/**
 * Da de alta un estacionamiento. Solo el administrador: la nómina de
 * estacionamientos es parte de la configuración del edificio, no algo que se
 * improvise en portería a las tres de la mañana.
 */
export async function addParkingSpot(input: {
  code: string;
  kind: ParkingKind;
  unitCode?: string;
  notes?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getAdminContext();
  if (!ctx) return { ok: false, error: NO_ADMIN };
  if (!ctx.buildingId) return { ok: false, error: "Edificio no encontrado" };

  const code = input.code.trim().toUpperCase();
  if (!code) return { ok: false, error: "Falta el número o código" };

  // Sin `toUpperCase`: el estacionamiento se liga al departamento comparando
  // el código tal cual ("Chañar 987 · 0012"). En mayúsculas no calzaba con el
  // padrón y el residente se quedaba sin ver su estacionamiento.
  const escrita = input.kind === "residente" ? input.unitCode?.trim() : null;
  if (input.kind === "residente" && !escrita) {
    return { ok: false, error: "Un estacionamiento de residente necesita su departamento" };
  }

  const db = createServiceClient();

  // El departamento se busca en el padrón y se guarda como está escrito ahí.
  // Antes quedaba el texto tal cual: "B · 802" contra el "B · 0802" del
  // residente, y ese estacionamiento no le aparecía a nadie.
  let unitCode: string | null = null;
  if (escrita) {
    const { data: padron } = await db
      .from("residents")
      .select("unit_code")
      .eq("building_id", ctx.buildingId);
    unitCode = unidadDelPadron(escrita, (padron ?? []).map((r) => r.unit_code));
    if (!unitCode) {
      return { ok: false, error: `No encontramos el departamento "${escrita}" en el padrón. Escríbelo como aparece en Residentes.` };
    }
  }

  const { error } = await db.from("parking_spots").insert({
    building_id: ctx.buildingId,
    code,
    kind: input.kind,
    unit_code: unitCode,
    notes: input.notes?.trim() || null,
  });

  if (error) {
    if (error.code === "23505") return { ok: false, error: `Ya existe el estacionamiento ${code}` };
    return { ok: false, error: await fallo("addParkingSpot", error) };
  }
  revalidatePath("/admin/estacionamientos");
  return { ok: true };
}

/** Sacar de circulación un estacionamiento (obra, pintura, se vendió). */
export async function setParkingSpotActive(
  spotId: string,
  active: boolean
): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getAdminContext();
  if (!ctx?.buildingId) return { ok: false, error: NO_ADMIN };

  const db = createServiceClient();
  const { error } = await db
    .from("parking_spots")
    .update({ active })
    .eq("id", spotId)
    .eq("building_id", ctx.buildingId);

  if (error) return { ok: false, error: await fallo("setParkingSpotActive", error) };
  revalidatePath("/admin/estacionamientos");
  return { ok: true };
}

/**
 * Liberar a mano. Pasa seguido: el auto se fue por el portón sin que nadie
 * marcara la salida, y el lugar queda ocupado en el sistema para siempre.
 */
export async function freeParkingSession(
  sessionId: string
): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getAdminContext();
  if (!ctx?.buildingId) return { ok: false, error: NO_ADMIN };

  try {
    await releaseSession(ctx.buildingId, sessionId, ctx.staffName);
  } catch {
    return { ok: false, error: "No se pudo liberar el estacionamiento" };
  }
  revalidatePath("/admin/estacionamientos");
  return { ok: true };
}

export async function updateResident(
  id: string,
  input: {
    unitCode: string;
    name: string;
    household?: string;
    rut?: string;
    contact?: string;
    email?: string;
    status: "activo" | "pendiente" | "inactivo";
    tipo?: "Propietario" | "Arrendatario" | "";
  }
): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getAdminContext();
  if (!ctx) return { ok: false, error: "Solo el administrador puede editar residentes" };
  if (!ctx.buildingId) return { ok: false, error: "Edificio no encontrado" };

  const tags: string[] = [];
  if (input.tipo === "Propietario" || input.tipo === "Arrendatario") tags.push(input.tipo);

  const db = createServiceClient();
  const { error } = await db
    .from("residents")
    .update({
      // Se guarda tal cual se escribió: el código puede llevar el nombre de
      // la torre y `toUpperCase` lo destruía.
      unit_code: input.unitCode.trim(),
      name: input.name.trim(),
      household: input.household?.trim() || null,
      rut: input.rut?.trim() || null,
      contact: input.contact?.trim() || null,
      invite_email: input.email?.trim().toLowerCase() || null,
      status: input.status,
      tags,
    })
    .eq("id", id)
    .eq("building_id", ctx.buildingId);

  if (error) return { ok: false, error: await fallo("updateResident", error) };
  return { ok: true };
}

// ── Frequent visitors ─────────────────────────────────────────────

export async function addFrequentVisitor(input: {
  name: string;
  rut?: string;
  reason?: string;
  defaultUnit?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getAdminContext();
  if (!ctx) return { ok: false, error: NO_ADMIN };
  if (!ctx.buildingId) return { ok: false, error: "Edificio no encontrado" };

  // Sin documento el visitante no se puede reconocer en portería, que es
  // justamente para lo que sirve tenerlo en la lista.
  const rut = normalizeRut(input.rut ?? "");
  if (rut.length < 7) {
    return { ok: false, error: "El RUT es obligatorio: es lo que identifica a la persona en portería" };
  }

  const db = createServiceClient();
  const { error } = await db.from("frequent_visitors").insert({
    building_id: ctx.buildingId,
    name: input.name,
    rut,
    reason: input.reason ?? null,
    default_unit: input.defaultUnit ?? null,
    last_unit: input.defaultUnit ?? null,
  });

  if (error) return { ok: false, error: await fallo("addFrequentVisitor", error) };
  return { ok: true };
}


// ── Residents bulk import ─────────────────────────────────────────

export async function importResidents(
  rows: Array<{
    unitCode: string;
    name: string;
    tipo?: string;
    household?: string;
    rut?: string;
    contact?: string;
    /** Con este correo se le puede dar acceso al portal después. */
    email?: string;
    status?: string;
  }>
): Promise<{ ok: boolean; inserted: number; conCorreo: number; error?: string }> {
  const ctx = await getAdminContext();
  if (!ctx) return { ok: false, inserted: 0, conCorreo: 0, error: NO_ADMIN };
  if (!ctx.buildingId) return { ok: false, inserted: 0, conCorreo: 0, error: "Edificio no encontrado" };

  const db = createServiceClient();
  const validStatuses = ["activo", "pendiente", "inactivo"];

  const records = rows.map((r) => {
    const tags: string[] = [];
    if (r.tipo === "Propietario" || r.tipo === "Arrendatario") tags.push(r.tipo);

    return {
      building_id: ctx.buildingId!,
      // El importador ya arma el código con su formato ("Norte-101"): pasarlo
      // por `toUpperCase` lo devolvía a "NORTE-101".
      unit_code: r.unitCode.trim(),
      name: r.name.trim(),
      household: r.household?.trim() || null,
      rut: r.rut?.trim() || null,
      contact: r.contact?.trim() || null,
      // Se guarda para poder invitarlo después; que quede acá no significa
      // que ya se le haya mandado nada — eso lo dice `invited_at`.
      invite_email: r.email?.trim().toLowerCase() || null,
      status: validStatuses.includes(r.status?.toLowerCase() ?? "")
        ? (r.status!.toLowerCase() as "activo" | "pendiente" | "inactivo")
        : "activo",
      tags,
    };
  });

  // Fetch existing unit codes for this building to split insert vs update
  const { data: existing } = await db
    .from("residents")
    .select("id, unit_code")
    .eq("building_id", ctx.buildingId);

  const existingMap = new Map((existing ?? []).map((r) => [r.unit_code, r.id]));

  const toInsert = records.filter((r) => !existingMap.has(r.unit_code));
  const toUpdate = records.filter((r) => existingMap.has(r.unit_code));

  let inserted = 0;
  const updateErrors: string[] = [];

  if (toInsert.length > 0) {
    const { error, count } = await db.from("residents").insert(toInsert).select();
    if (error) return { ok: false, inserted: 0, conCorreo: 0, error: await fallo("importResidents", error) };
    inserted += count ?? toInsert.length;
  }

  for (const r of toUpdate) {
    const id = existingMap.get(r.unit_code)!;
    const { error } = await db
      .from("residents")
      .update({
        name: r.name, household: r.household, rut: r.rut, contact: r.contact,
        status: r.status, tags: r.tags,
        // Sin correo en el archivo no se borra el que ya estaba: puede ser
        // el de una invitación que ya se mandó.
        ...(r.invite_email ? { invite_email: r.invite_email } : {}),
      })
      .eq("id", id);
    if (error) updateErrors.push(r.unit_code);
    else inserted++;
  }

  const conCorreo = records.filter((r) => r.invite_email).length;

  if (updateErrors.length > 0) {
    return { ok: true, inserted, conCorreo, error: `Advertencia: no se pudieron actualizar ${updateErrors.length} unidades (${updateErrors.join(", ")})` };
  }

  return { ok: true, inserted, conCorreo };
}
