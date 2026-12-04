/**
 * Ninguna acción de portería o de administración toca la base si quien la
 * llama es un residente o no tiene sesión.
 *
 * Las Server Actions son endpoints públicos: cualquiera con una cuenta puede
 * llamarlas con los argumentos que quiera, aunque la pantalla no le muestre
 * el botón. Este test las llama todas con un residente que sí tiene edificio
 * (para que el rol sea lo único que lo frena) y revisa que la base no se
 * haya consultado ni escrito.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Rol = "admin" | "conserje" | "residente";

const estado = vi.hoisted(() => ({
  rol: "residente" as Rol | null,
  consultas: [] as string[],
}));

/** Un cliente de Supabase falso que anota cada tabla que se toca. */
vi.mock("@/lib/supabase-server", () => {
  const cadena = (): unknown =>
    new Proxy(function () {}, {
      get(_t, prop) {
        if (prop === "then") {
          return (ok: (v: unknown) => void) => ok({ data: null, error: null, count: 0 });
        }
        return () => cadena();
      },
      apply: () => cadena(),
    });
  const cliente = {
    from(tabla: string) {
      estado.consultas.push(tabla);
      return cadena();
    },
    rpc(nombre: string) {
      estado.consultas.push("rpc:" + nombre);
      return cadena();
    },
    auth: { admin: new Proxy({}, { get: () => () => { estado.consultas.push("auth.admin"); return cadena(); } }) },
    storage: { from: () => { estado.consultas.push("storage"); return cadena(); } },
  };
  return { createServerClient: () => cliente };
});

const usuario = { id: "u-1", email: "vecino@demo.cl", app_metadata: {}, user_metadata: {} };

vi.mock("@/lib/sesion", () => ({
  getSessionUser: async () => (estado.rol ? usuario : null),
  getSesion: async () =>
    estado.rol
      ? { user: usuario, role: estado.rol, fullName: "Vecino Demo", organizationId: "org-1", buildingId: "b-1" }
      : null,
}));

vi.mock("@/lib/user-context", () => ({
  getUserContext: async () =>
    estado.rol
      ? {
          userId: usuario.id,
          role: estado.rol,
          staffName: "Vecino Demo",
          orgId: "org-1",
          orgName: "Demo",
          buildingId: "b-1",
          buildingName: "Edificio Demo",
          unitsTotal: 10,
        }
      : null,
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => {} }),
  headers: async () => new Headers(),
}));
vi.mock("@/lib/errores-servidor", async (original) => ({
  ...(await original<typeof import("@/lib/errores-servidor")>()),
  anotarError: async () => {},
}));

import * as administracion from "@/app/actions";
import * as asistencia from "@/app/asistencia-actions";
import * as autoregistro from "@/app/autoregistro-actions";
import * as avisos from "@/app/avisos-actions";
import * as citofono from "@/app/citofono-actions";
import * as config from "@/app/config-actions";
import * as encomiendas from "@/app/encomiendas-actions";
import * as onboarding from "@/app/onboarding-actions";
import * as personal from "@/app/personal-actions";
import * as porteria from "@/app/porteria-actions";

type Accion = (...args: unknown[]) => Promise<unknown>;

/** Lo que un residente no puede hacer, y por eso no debe llegar a la base. */
const SOLO_PERSONAL: Record<string, Record<string, unknown>> = {
  "actions.ts": administracion,
  "asistencia-actions.ts": {
    markAttendanceByRut: asistencia.markAttendanceByRut,
    closeAttendanceAsAdmin: asistencia.closeAttendanceAsAdmin,
  },
  "autoregistro-actions.ts": {
    aprobarSolicitud: autoregistro.aprobarSolicitud,
    rechazarSolicitud: autoregistro.rechazarSolicitud,
    verCodigoEdificio: autoregistro.verCodigoEdificio,
    cambiarCodigoEdificio: autoregistro.cambiarCodigoEdificio,
  },
  "avisos-actions.ts": avisos,
  "citofono-actions.ts": {
    checkPassForVisitor: citofono.checkPassForVisitor,
    createAccessRequest: citofono.createAccessRequest,
    consumePass: citofono.consumePass,
    pollAccessRequest: citofono.pollAccessRequest,
    registerApprovedRequest: citofono.registerApprovedRequest,
    cancelAccessRequest: citofono.cancelAccessRequest,
    inviteResidentToPortal: citofono.inviteResidentToPortal,
    inviteResidentsBulk: citofono.inviteResidentsBulk,
    lookupPass: citofono.lookupPass,
    registerPassEntry: citofono.registerPassEntry,
  },
  "config-actions.ts": { guardarEdificio: config.guardarEdificio },
  "encomiendas-actions.ts": {
    entregarEncomienda: encomiendas.entregarEncomienda,
    lookupScan: encomiendas.lookupScan,
  },
  "onboarding-actions.ts": { inviteConserje: onboarding.inviteConserje },
  "personal-actions.ts": {
    addStaffMember: personal.addStaffMember,
    updateStaffMember: personal.updateStaffMember,
    deactivateStaffMember: personal.deactivateStaffMember,
    addShift: personal.addShift,
    registerConserjeArrival: personal.registerConserjeArrival,
    endShift: personal.endShift,
  },
  "porteria-actions.ts": porteria,
};

/**
 * Argumentos que parecen de verdad: si una acción no revisa el rol, con
 * estos llegaría hasta la consulta y el test la atraparía.
 */
const ARGUMENTOS: unknown[] = [
  new Proxy(
    {},
    {
      get: (_t, prop) =>
        prop === "then" ? undefined : prop === "ids" || prop === "rows" || prop === "residentes" ? ["x"] : "A-101",
    }
  ),
  "A-101",
  "x",
];

const casos = Object.entries(SOLO_PERSONAL).flatMap(([archivo, mod]) =>
  Object.entries(mod)
    .filter(([, f]) => typeof f === "function")
    .map(([nombre, f]) => [`${archivo} → ${nombre}`, f as Accion] as const)
);

describe.each([
  ["un residente", "residente" as const],
  ["alguien sin sesión", null],
])("%s", (_quien, rol) => {
  beforeEach(() => {
    estado.rol = rol;
    estado.consultas = [];
  });

  it.each(casos)("%s no toca la base", async (_nombre, accion) => {
    try {
      await accion(...ARGUMENTOS);
    } catch {
      // Lanzar también es negarse; lo que importa es que no haya consultado.
    }
    expect(estado.consultas).toEqual([]);
  });
});

describe("el conserje", () => {
  beforeEach(() => {
    estado.rol = "conserje";
    estado.consultas = [];
  });

  const soloAdmin = [
    ...Object.entries(administracion),
    ["closeAttendanceAsAdmin", asistencia.closeAttendanceAsAdmin],
    ["cambiarCodigoEdificio", autoregistro.cambiarCodigoEdificio],
    ...Object.entries(avisos),
    ["guardarEdificio", config.guardarEdificio],
    ["addStaffMember", personal.addStaffMember],
    ["updateStaffMember", personal.updateStaffMember],
    ["deactivateStaffMember", personal.deactivateStaffMember],
    ["addShift", personal.addShift],
    ["inviteConserje", onboarding.inviteConserje],
  ].filter(([, f]) => typeof f === "function") as [string, Accion][];

  it.each(soloAdmin)("no puede usar %s (es del administrador)", async (_n, accion) => {
    try {
      await accion(...ARGUMENTOS);
    } catch {}
    expect(estado.consultas).toEqual([]);
  });
});
