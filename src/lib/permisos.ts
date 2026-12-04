/**
 * Quién puede hacer qué en Portex.
 *
 * Son reglas puras, sin base ni sesión, para que cada acción del servidor
 * pregunte lo mismo con las mismas palabras y para poder probarlas solas.
 * La sesión la resuelve `lib/sesion.ts`; esto solo decide con el rol.
 */

export type Rol = "admin" | "conserje" | "residente";

/**
 * Lo de portería —registrar ingresos, consultar patentes y RUT, ver pases,
 * revisar autorregistros— es del conserje y del administrador. Un residente
 * con sesión nunca: vería quién visita a quién y de quién es cada auto.
 */
export function puedePorteria(rol: string | null | undefined): boolean {
  return rol === "conserje" || rol === "admin";
}

/** Escrituras de administración: personal, turnos, padrón, configuración. */
export function esAdmin(rol: string | null | undefined): boolean {
  return rol === "admin";
}

export const NO_ADMIN = "Solo el administrador puede hacer esto";
