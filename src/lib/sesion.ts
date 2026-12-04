import "server-only";

import { cache } from "react";
import type { User } from "@supabase/supabase-js";
import { createAuthServerClient } from "./supabase-auth-server";
import { createServerClient } from "./supabase-server";

/**
 * La sesión, leída una sola vez por pedido.
 *
 * Antes cada archivo de acciones armaba su propio cliente de Supabase para
 * preguntar quién es el usuario, y una página que llamaba a tres funciones
 * hacía tres viajes a Auth y tres a `profiles`. Con `cache()` de React la
 * respuesta se comparte dentro del mismo pedido y se olvida al terminar: no
 * hay riesgo de que la sesión de una persona aparezca en la de otra.
 */

/** El usuario autenticado, o null si no hay sesión. */
export const getSessionUser = cache(async (): Promise<User | null> => {
  const supabase = await createAuthServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

export interface Sesion {
  user: User;
  /** Null cuando la cuenta todavía no tiene perfil (recién creada). */
  role: string | null;
  fullName: string | null;
  organizationId: string | null;
  /** Hoy un edificio por organización: el primero que aparezca. */
  buildingId: string | null;
}

/** Usuario + perfil + edificio. Null si no hay sesión. */
export const getSesion = cache(async (): Promise<Sesion | null> => {
  const user = await getSessionUser();
  if (!user) return null;

  const db = createServerClient();
  const { data: profile } = await db
    .from("profiles")
    .select("organization_id, full_name, role")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile) {
    return { user, role: null, fullName: null, organizationId: null, buildingId: null };
  }

  let buildingId: string | null = null;
  if (profile.organization_id) {
    const { data: building } = await db
      .from("buildings")
      .select("id")
      .eq("organization_id", profile.organization_id)
      .limit(1)
      .maybeSingle();
    buildingId = building?.id ?? null;
  }

  return {
    user,
    role: profile.role,
    fullName: profile.full_name,
    organizationId: profile.organization_id,
    buildingId,
  };
});
