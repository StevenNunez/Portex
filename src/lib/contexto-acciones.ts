import "server-only";

import { getSesion } from "@/lib/sesion";
import { esAdmin, puedePorteria } from "@/lib/permisos";

/**
 * Los contextos que usan las acciones de administración y portería.
 * Viven acá y no en un archivo "use server" porque ahí cada función
 * exportada se vuelve un endpoint que cualquiera puede llamar.
 */

/**
 * La sesión de quien llama, con el nombre y rol que usan estas acciones.
 * Sin perfil no hay rol: antes se asumía "conserje" y eso abría las
 * consultas de portería a una cuenta recién creada sin edificio.
 */
export async function getSessionContext() {
  const s = await getSesion();
  if (!s) return null;
  return {
    user: s.user,
    staffName: s.fullName ?? "Conserje",
    role: s.role,
    organizationId: s.organizationId,
    buildingId: s.organizationId ? s.buildingId : null,
  };
}

/**
 * Contexto de sesión que además exige rol admin.
 * Devuelve null si el usuario no es admin — las acciones que lo usan
 * deben cortar ahí: son escrituras que un conserje no puede hacer.
 */
export async function getAdminContext() {
  const ctx = await getSessionContext();
  if (!ctx || !esAdmin(ctx.role)) return null;
  return ctx;
}

/**
 * Contexto para lo que hace la portería: registrar ingresos y consultar
 * patentes, RUT y estacionamientos. Lo puede usar el conserje y el
 * administrador (que también registra desde su panel), nunca un residente.
 */
export async function getPorteriaContext() {
  const ctx = await getSessionContext();
  if (!ctx || !puedePorteria(ctx.role)) return null;
  return ctx;
}
