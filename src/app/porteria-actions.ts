"use server";

/**
 * Lo que registra la portería: ingresos, salidas, encomiendas y vehículos,
 * y las consultas de patente, RUT y estacionamientos que hace antes de abrir.
 */

import { insertAccessLog } from "@/lib/db";
import { rememberVisitor, findVisitorByRut, type KnownVisitor } from "@/lib/visitantes";
import { findActivePassByRut } from "@/lib/citofono";
import { normalizeRut } from "@/lib/rut";
import { findVehicleByPlate, getAvailability, getSpots, occupySpot, releaseByPlate } from "@/lib/parking";
import type { ParkingAvailability } from "@/lib/parking-types";
import { NOTICE_LABEL, notifyBuilding, notifyUnit, type NoticeKind } from "@/lib/avisos";
import { marcarAvisada, registrarEncomienda } from "@/lib/encomiendas";
import { createServerClient as createServiceClient } from "@/lib/supabase-server";
import type { AccessType } from "@/lib/database.types";
import { getPorteriaContext } from "@/lib/contexto-acciones";

// ── Access log ───────────────────────────────────────────────────

export interface RegisterEntryInput {
  type: AccessType;
  who: string;
  context?: string;
  unit?: string;
  plate?: string;
  /** Solicitud que respaldó este ingreso, si pasó por el citófono. */
  requestId?: string;
  /** "Carla Mena · app", "Pase previo · Carla Mena", "Sin respuesta de la unidad". */
  authorizedBy?: string;
  /** La identidad del visitante. Con esto el sistema lo reconoce la próxima vez. */
  rut?: string;
  /** "Visita", "Servicio", "Delivery"… queda en el padrón de recurrentes. */
  reason?: string;
  /** Estacionamiento que el conserje aceptó darle a este auto. */
  parkingSpotId?: string;
  /**
   * El trabajo que viene a hacer un proveedor. Es lo que separa "llegó VTR
   * al 1204" de "cortan el agua de todo el edificio": lo segundo le importa
   * a las 312 unidades y hasta ahora no se enteraba nadie.
   */
  servicio?: {
    kind: NoticeKind;
    scope: "edificio" | "unidad";
    /** Cuánto va a durar, en horas. Sin esto el aviso no tiene término. */
    horas?: number;
  };
}

export interface RegisterEntryResult {
  ok: true;
  id: string;
  recorded_at: string;
  who: string;
  unit: string | null;
  plate: string | null;
  recorded_by: string | null;
  /**
   * Qué pasó con el estacionamiento. Se informa por separado porque el ingreso
   * ya quedó registrado igual: si el lugar se ocupó entremedio, el conserje
   * tiene que enterarse, pero la persona no se queda sin entrar por eso.
   */
  parking?: { assigned: boolean; code?: string; error?: string };
  /**
   * La encomienda que quedó guardada. **Sin el código a propósito**: si el
   * conserje lo viera, verificarlo no probaría nada — podría dictárselo él
   * mismo a quien pase. El código vive en el teléfono del departamento; la
   * portería solo comprueba que quien viene lo trae.
   */
  parcel?: { id: string };
  /** Si al departamento le sonó el teléfono, y en cuántos aparatos. */
  avisados?: number;
  /** El aviso que quedó publicado por el trabajo de un proveedor. */
  aviso?: { id: string; scope: "edificio" | "unidad" };
}

export async function registerEntry(
  input: RegisterEntryInput
): Promise<RegisterEntryResult> {
  const ctx = await getPorteriaContext();
  if (!ctx) throw new Error("Solo la portería puede registrar ingresos");
  if (!ctx.buildingId) throw new Error("Edificio no encontrado");

  const rut = input.rut ? normalizeRut(input.rut) : undefined;

  const row = await insertAccessLog({
    building_id: ctx.buildingId,
    type: input.type,
    who: input.who,
    context: input.context,
    unit: input.unit,
    plate: input.plate,
    recorded_by: ctx.staffName,
    request_id: input.requestId,
    authorized_by: input.authorizedBy,
    rut,
  });

  // El sistema aprende de cada ingreso: la próxima vez basta el RUT.
  if (rut) {
    try {
      await rememberVisitor({
        buildingId: ctx.buildingId,
        rut,
        name: input.who,
        unit: input.unit ?? null,
        reason: input.reason ?? null,
      });
    } catch {
      /* el ingreso ya quedó registrado; el padrón se pone al día en la próxima */
    }
  }

  // Cerrar el círculo: la solicitud queda apuntando al ingreso real,
  // así el administrador puede reconstruir el caso completo.
  if (input.requestId) {
    const db = createServiceClient();
    await db
      .from("access_requests")
      .update({ access_log_id: row.id })
      .eq("id", input.requestId)
      .eq("building_id", ctx.buildingId);
  }

  // ── Estacionamiento ──────────────────────────────────────────
  let parking: RegisterEntryResult["parking"];

  if (input.parkingSpotId && input.plate) {
    const spots = await getSpots(ctx.buildingId);
    const spot = spots.find((s) => s.id === input.parkingSpotId);
    const result = await occupySpot({
      buildingId: ctx.buildingId,
      spotId: input.parkingSpotId,
      plate: input.plate,
      driverName: input.who,
      rut,
      unitCode: input.unit ?? null,
      accessLogId: row.id,
      createdBy: ctx.staffName,
    });
    parking = result.ok
      ? { assigned: true, code: spot?.code }
      : { assigned: false, error: result.error };
  }

  // El auto se va, el lugar queda libre. Si no tenía estacionamiento asignado
  // esto no hace nada: la mayoría de la gente entra caminando.
  if (input.type === "out" && input.plate) {
    try {
      const released = await releaseByPlate(ctx.buildingId, input.plate, ctx.staffName);
      if (released) parking = { assigned: false };
    } catch {
      /* la salida ya quedó registrada; el estacionamiento se libera a mano */
    }
  }

  // ── Lo que le llegó al departamento ──────────────────────────
  //
  // Acá se cierra el "bajo a preguntar si llegó algo": el paquete queda
  // guardado con su código de retiro y al departamento le suena el teléfono.
  // Ninguna de las dos cosas puede voltear el ingreso, que ya está escrito.
  let parcel: RegisterEntryResult["parcel"];
  let avisados: number | undefined;

  if (input.type === "parcel" && input.unit) {
    try {
      const { data: resident } = await createServiceClient()
        .from("residents")
        .select("id")
        .eq("building_id", ctx.buildingId)
        .eq("unit_code", input.unit)
        .limit(1)
        .maybeSingle();

      const res = await registrarEncomienda({
        buildingId: ctx.buildingId,
        unitCode: input.unit,
        residentId: resident?.id ?? null,
        courier: input.who,
        description: input.context ?? null,
        receivedBy: ctx.staffName,
        accessLogId: row.id,
      });

      if (res.ok && res.parcel) {
        parcel = { id: res.parcel.id };
        avisados = await notifyUnit(ctx.buildingId, input.unit, {
          title: `Llegó una encomienda · ${input.who}`,
          body: `Te espera en portería. Código de retiro: ${res.parcel.code.slice(0, 3)} ${res.parcel.code.slice(3)}.`,
          url: "/residente",
          tag: `parcel-${res.parcel.id}`,
        });
        if (avisados > 0) await marcarAvisada(res.parcel.id);
      }
    } catch {
      /* el paquete quedó en la bitácora aunque falle el aviso */
    }
  }

  // Una visita que la portería dejó pasar sin que el departamento la
  // autorizara por la app: ni pase ni citófono (le avisaron por teléfono, o
  // el conserje la conoce). Es justo la que el residente más necesita saber:
  // si no la esperaba, es el momento de decirlo. Con pase o citófono ya se
  // avisa por esos caminos.
  if (input.type === "in" && input.unit && !input.requestId && !input.authorizedBy) {
    try {
      const hora = new Date(row.recorded_at).toLocaleTimeString("es-CL", {
        timeZone: "America/Santiago",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
      avisados = await notifyUnit(ctx.buildingId, input.unit, {
        title: `Llegó ${input.who}`,
        body: `La portería lo registró para tu departamento a las ${hora}. Si no esperabas esta visita, avisa a conserjería.`,
        url: "/residente",
        tag: `llegada-${row.id}`,
        ttl: 3600,
      });
    } catch {
      /* el ingreso ya quedó registrado */
    }
  }

  // La pizza no se guarda ni tiene código: el residente baja a buscarla.
  // Lo único que faltaba era enterarse de que llegó.
  if (input.type === "delivery" && input.unit) {
    try {
      avisados = await notifyUnit(ctx.buildingId, input.unit, {
        title: `Tu pedido está en portería`,
        body: `${input.who} acaba de dejarlo abajo.`,
        url: "/residente",
        tag: `delivery-${row.id}`,
      });
    } catch {
      /* idem */
    }
  }

  // ── El trabajo que viene a hacer ─────────────────────────────
  //
  // El proveedor no solo entra: viene a hacer algo que le cambia el día a
  // alguien. Queda publicado como aviso —con hasta cuándo dura— y se le
  // manda a quien le toca.
  let aviso: RegisterEntryResult["aviso"];

  if (input.servicio) {
    try {
      const db = createServiceClient();
      const inicio = new Date();
      const fin = input.servicio.horas
        ? new Date(inicio.getTime() + input.servicio.horas * 3_600_000)
        : null;

      const { data: noticeRow } = await db
        .from("notices")
        .insert({
          building_id: ctx.buildingId,
          kind: input.servicio.kind,
          title: input.who,
          body: input.context ?? null,
          scope: input.servicio.scope,
          unit_code: input.servicio.scope === "unidad" ? (input.unit ?? null) : null,
          starts_at: inicio.toISOString(),
          ends_at: fin?.toISOString() ?? null,
          source: "porteria",
          access_log_id: row.id,
          created_by_name: ctx.staffName,
        })
        .select("id")
        .single();

      const hasta = fin
        ? ` hasta las ${fin.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Santiago" })}`
        : "";
      const payload = {
        title: `${NOTICE_LABEL[input.servicio.kind]} · ${input.who}`,
        body:
          input.servicio.scope === "edificio"
            ? `Está trabajando en el edificio${hasta}.${input.context ? ` ${input.context}` : ""}`
            : `Llegó a tu departamento${hasta}.${input.context ? ` ${input.context}` : ""}`,
        url: "/residente",
        tag: `notice-${noticeRow?.id ?? row.id}`,
      };

      avisados =
        input.servicio.scope === "edificio"
          ? await notifyBuilding(ctx.buildingId, payload)
          : input.unit
          ? await notifyUnit(ctx.buildingId, input.unit, payload)
          : 0;

      if (noticeRow?.id) {
        aviso = { id: noticeRow.id, scope: input.servicio.scope };
        if (avisados > 0) {
          await db
            .from("notices")
            .update({ notified_at: new Date().toISOString() })
            .eq("id", noticeRow.id);
        }
      }
    } catch {
      /* el ingreso del proveedor ya quedó registrado */
    }
  }

  return {
    ok: true,
    id: row.id,
    recorded_at: row.recorded_at,
    who: row.who,
    unit: row.unit,
    plate: row.plate,
    recorded_by: row.recorded_by,
    parking,
    parcel,
    avisados,
    aviso,
  };
}

/**
 * ¿De quién es este auto?
 *
 * La portería lo pregunta al tipear una patente. Si es de un residente, el
 * conserje se entera antes de registrarlo como visita — y sabe a qué puerta
 * tocar cuando el auto está mal estacionado.
 */
export async function lookupPlate(plate: string): Promise<{
  plate: string;
  model: string | null;
  unitCode: string;
  residentName: string;
} | null> {
  const ctx = await getPorteriaContext();
  if (!ctx?.buildingId) return null;
  return findVehicleByPlate(ctx.buildingId, plate);
}

/**
 * Qué estacionamiento ofrecerle a una visita que va a cierta unidad.
 * Lo consulta el drawer de portería en cuanto sabe patente y depto.
 */
export async function getParkingForUnit(
  unitCode?: string | null
): Promise<ParkingAvailability | null> {
  const ctx = await getPorteriaContext();
  if (!ctx?.buildingId) return null;
  const availability = await getAvailability(ctx.buildingId, unitCode);

  // Edificio sin estacionamientos cargados: el módulo no aplica y la portería
  // no muestra nada. Ojo con la condición: un cupo prestado por un vecino es
  // razón suficiente para hablar, aunque el depto no tenga estacionamiento
  // propio y no queden cupos de visita.
  const noHayNadaQueDecir =
    !availability.suggestion &&
    !availability.unitSpot &&
    availability.totalVisitorSpots === 0;

  return noHayNadaQueDecir ? null : availability;
}

export interface RutLookupResult {
  found: boolean;
  visitor?: KnownVisitor;
  /** Residente de la unidad a la que suele ir, para saltarse la búsqueda. */
  residentId?: string;
  residentName?: string;
  /** La unidad ya la anunció: entra sin esperar autorización. */
  pass?: {
    id: string;
    visitorName: string;
    authorizedBy: string;
    unitCode: string;
    residentId: string;
    residentName: string;
    validUntil: string;
    note: string | null;
  };
}

/**
 * "Buenos días, su RUT por favor" — 26.011.410-7.
 * Si el sistema ya lo conoce devuelve nombre y a quién visita, y el
 * conserje solo confirma. Es el atajo que hace el registro de 7 segundos.
 */
export async function lookupVisitorByRut(rut: string): Promise<RutLookupResult> {
  const ctx = await getPorteriaContext();
  if (!ctx?.buildingId) return { found: false };

  // Un pase vigente resuelve la visita completa con solo el RUT.
  const passHit = await findActivePassByRut(ctx.buildingId, rut);
  const pass = passHit
    ? {
        id: passHit.pass.id,
        visitorName: passHit.pass.visitor_name,
        authorizedBy: passHit.pass.created_by_name ?? passHit.residentName,
        unitCode: passHit.unitCode,
        residentId: passHit.residentId,
        residentName: passHit.residentName,
        validUntil: passHit.pass.valid_until,
        note: passHit.pass.note,
      }
    : undefined;

  const visitor = await findVisitorByRut(ctx.buildingId, rut);

  if (!visitor) {
    // Primera vez que viene, pero la unidad lo estaba esperando.
    return pass ? { found: true, pass } : { found: false };
  }

  if (!visitor.unit) return { found: true, visitor, pass };

  const db = createServiceClient();
  const { data: resident } = await db
    .from("residents")
    .select("id, name")
    .eq("building_id", ctx.buildingId)
    .eq("unit_code", visitor.unit)
    .maybeSingle();

  return {
    found: true,
    visitor,
    residentId: resident?.id,
    residentName: resident?.name,
    pass,
  };
}
