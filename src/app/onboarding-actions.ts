"use server";

/**
 * Alta de una organización nueva y entrada de quien llega invitado.
 */

import { invitarPorCorreo } from "@/lib/invitacion-correo";
import { leerInvitacion } from "@/lib/invitacion-datos";
import { createServerClient as createServiceClient } from "@/lib/supabase-server";
import { fallo } from "@/lib/errores-servidor";
import { getSessionUser } from "@/lib/sesion";
import { esAdmin, NO_ADMIN } from "@/lib/permisos";
import { getAdminContext, getSessionContext } from "@/lib/contexto-acciones";

// ── Onboarding ───────────────────────────────────────────────────

export async function createOnboardingOrg(input: {
  name: string;
  city?: string;
}): Promise<{ ok: boolean; orgId?: string; error?: string }> {
  const ctx = await getSessionContext();
  if (!ctx) return { ok: false, error: "No autenticado" };

  // El onboarding es para quien acaba de registrarse y no pertenece a
  // ninguna organización. Sin esto, un conserje invitado podía crearse
  // una organización propia y sacarse del condominio que lo contrató.
  if (ctx.organizationId) {
    return { ok: false, error: "Tu cuenta ya pertenece a una organización" };
  }
  if (!esAdmin(ctx.role)) {
    return { ok: false, error: "Solo una cuenta de administrador puede crear una organización" };
  }

  const user = ctx.user;
  const db = createServiceClient();

  const slug =
    input.name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9-]/g, "") +
    "-" +
    Date.now().toString(36);

  const { data: org, error: orgErr } = await db
    .from("organizations")
    .insert({ name: input.name, slug })
    .select("id")
    .single();

  if (orgErr || !org) {
    return { ok: false, error: await fallo("createOnboardingOrg", orgErr ?? new Error("Sin organización creada")) };
  }

  await db
    .from("profiles")
    .update({ organization_id: org.id })
    .eq("id", user.id);

  return { ok: true, orgId: org.id };
}

export async function createOnboardingBuilding(input: {
  name: string;
  address?: string;
  orgId: string;
  towers: number;
  unitsPerTower: number;
}): Promise<{ ok: boolean; buildingId?: string; error?: string }> {
  const ctx = await getAdminContext();
  if (!ctx) return { ok: false, error: NO_ADMIN };

  // El edificio se cuelga de la organización de la sesión, no del orgId
  // que llega del cliente: si no, se podían crear edificios dentro de
  // la organización de otro.
  const organizationId = ctx.organizationId;
  if (!organizationId) {
    return { ok: false, error: "Primero tienes que crear tu organización" };
  }
  if (ctx.buildingId) {
    return { ok: false, error: "Tu organización ya tiene un edificio registrado" };
  }

  const db = createServiceClient();

  const { data: building, error } = await db
    .from("buildings")
    .insert({
      name: input.name,
      address: input.address ?? null,
      units_total: input.towers * input.unitsPerTower,
      organization_id: organizationId,
    })
    .select("id")
    .single();

  if (error || !building) {
    return { ok: false, error: await fallo("createOnboardingBuilding", error ?? new Error("Sin edificio creado")) };
  }

  return { ok: true, buildingId: building.id };
}

export async function inviteConserje(input: {
  email: string;
  name?: string;
  organizationId: string;
}): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getAdminContext();
  if (!ctx) return { ok: false, error: NO_ADMIN };

  // La organización sale de la sesión, no de lo que manda el cliente:
  // así nadie puede invitar gente a una organización ajena.
  const organizationId = ctx.organizationId;
  if (!organizationId) return { ok: false, error: "Organización no encontrada" };

  const db = createServiceClient();

  // Resolve the building for this org so we can create the staff record
  const { data: building } = await db
    .from("buildings")
    .select("id")
    .eq("organization_id", organizationId)
    .limit(1)
    .maybeSingle();

  const res = await invitarPorCorreo({
    email: input.email,
    nombre: input.name,
    invitacion: {
      role: "conserje",
      organization_id: organizationId,
      ...(input.name ? { full_name: input.name } : {}),
    },
  });

  if (res.estado === "error") return { ok: false, error: res.error };

  // Create the staff record so they appear in the personnel list immediately.
  // El correo va guardado: es lo que permite reconocer esta ficha cuando la
  // persona acepte la invitación y entre por primera vez.
  if (building?.id) {
    await db.from("staff").insert({
      building_id: building.id,
      name: input.name ?? input.email,
      role: "Conserje",
      email: input.email.trim().toLowerCase(),
      active: true,
    });
  }

  return { ok: true };
}

/**
 * Lo que hay que mostrarle a alguien que está terminando de crear su cuenta:
 * con qué correo entra y a qué edificio queda ligado. Es la única forma de
 * que sepa que su cuenta ya está vinculada al condominio y no está
 * registrándose desde cero.
 */
export async function datosDeInvitacion(): Promise<{
  email: string | null;
  orgName: string | null;
  buildingName: string | null;
  role: string | null;
}> {
  const user = await getSessionUser();
  if (!user) return { email: null, orgName: null, buildingName: null, role: null };

  const invitacion = leerInvitacion(user);
  const organizationId = invitacion?.organization_id ?? null;
  const role = invitacion?.role ?? null;

  if (!organizationId) {
    return { email: user.email ?? null, orgName: null, buildingName: null, role };
  }

  const db = createServiceClient();
  const [{ data: org }, { data: building }] = await Promise.all([
    db.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    db.from("buildings").select("name").eq("organization_id", organizationId).limit(1).maybeSingle(),
  ]);

  return {
    email: user.email ?? null,
    orgName: org?.name ?? null,
    buildingName: building?.name ?? null,
    role,
  };
}

// Se llama desde update-password, cuando la persona invitada define su
// contraseña. La organización y el rol salen de `app_metadata.invitacion`,
// que grabó la clave de servicio al invitar (`lib/auth-admin.ts`). Nunca de
// `user_metadata`: ese lo reescribe el propio usuario con
// `supabase.auth.updateUser`, y leerlo de ahí dejaba que cualquiera se
// declarara admin de la organización que quisiera.
export async function syncInvitedProfile(input: {
  fullName?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "No autenticado" };

  const invitacion = leerInvitacion(user);
  if (!invitacion) {
    return { ok: false, error: "Tu invitación no tiene una organización asociada. Pide una nueva al administrador." };
  }
  const organizationId = invitacion.organization_id;
  const role = invitacion.role;

  const fullName = input.fullName?.trim() || invitacion.full_name;

  const db = createServiceClient();

  const { error } = await db.from("profiles").upsert({
    id: user.id,
    organization_id: organizationId,
    role,
    ...(fullName ? { full_name: fullName } : {}),
  });

  if (error) return { ok: false, error: await fallo("syncInvitedProfile", error) };

  // Conserje invitado: su ficha de personal pasa a tener dueño. Sin esto la
  // ficha queda huérfana —el administrador la mantiene a mano y el trabajador
  // no puede corregir ni su propio teléfono—. Se reconoce por el correo, que
  // es con lo que se lo invitó.
  if ((role === "conserje" || role === "admin") && user.email) {
    const { data: edificio } = await db
      .from("buildings")
      .select("id")
      .eq("organization_id", organizationId)
      .limit(1)
      .maybeSingle();

    if (edificio?.id) {
      await db
        .from("staff")
        .update({ profile_id: user.id })
        .eq("building_id", edificio.id)
        .ilike("email", user.email)
        .is("profile_id", null);
    }
  }

  // Residente invitado: dejarlo ligado a su unidad, que es lo que le
  // permite aprobar visitas.
  const residentId = invitacion.resident_id ?? null;
  if (role === "residente" && residentId) {
    const { data: resident } = await db
      .from("residents")
      .select("building_id")
      .eq("id", residentId)
      .maybeSingle();

    if (resident?.building_id) {
      await db.from("resident_members").upsert(
        { resident_id: residentId, profile_id: user.id, building_id: resident.building_id },
        { onConflict: "resident_id,profile_id" }
      );
    }
  }

  // Update the staff record: replace the email placeholder with the real name
  if (fullName && user.email) {
    const { data: building } = await db
      .from("buildings")
      .select("id")
      .eq("organization_id", organizationId)
      .limit(1)
      .maybeSingle();

    if (building?.id) {
      await db
        .from("staff")
        .update({ name: fullName })
        .eq("building_id", building.id)
        .eq("name", user.email);
    }
  }

  return { ok: true };
}
