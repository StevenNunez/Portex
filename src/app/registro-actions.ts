"use server";

import { createServerClient as createServiceClient } from "@/lib/supabase-server";
import { createAuthServerClient } from "@/lib/supabase-auth-server";
import { buscarUsuarioPorEmail } from "@/lib/auth-admin";
import { enviarCodigoDeConfirmacion, sendWelcomeEmail } from "@/lib/email";
import { anotarError } from "@/lib/errores-servidor";

/**
 * Crear cuenta con un código que manda la app, no Supabase.
 *
 * Paso 1 (`pedirCodigoDeRegistro`): se crea la cuenta sin confirmar y le llega
 * un código de 8 dígitos por nuestro correo. Paso 2 (`confirmarRegistro`): con
 * el código se confirma el correo, se abre la sesión y se guarda la clave.
 *
 * La clave se guarda recién en el paso 2 a propósito: comprobado contra
 * Supabase (04-12-2026), canjear el código de una cuenta sin confirmar le
 * borra la clave con que se creó; puesta después, entra sin problema. Y se
 * guarda con la sesión de la persona, no con la clave de servicio, porque
 * esa cierra todas las sesiones.
 *
 * Son acciones sin sesión: de ahí los frenos por correo, en memoria del
 * proceso (en Fluid Compute la instancia se reutiliza, así que frenan casi
 * siempre; no son una garantía).
 */

const CORREO_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ESPERA_ENTRE_CODIGOS_MS = 45_000;
const INTENTOS_POR_HORA = 8;

const ultimoCodigo = new Map<string, number>();
const intentos = new Map<string, { desde: number; n: number }>();

function limpiar(ahora: number) {
  for (const [k, t] of ultimoCodigo) if (ahora - t > 10 * 60_000) ultimoCodigo.delete(k);
  for (const [k, v] of intentos) if (ahora - v.desde > 60 * 60_000) intentos.delete(k);
}

type Resultado = { ok: true } | { ok: false; error: string };

async function cuentaPorCorreo(email: string) {
  const cuenta = await buscarUsuarioPorEmail(email);
  if (!cuenta) return null;
  const { data } = await createServiceClient().auth.admin.getUserById(cuenta.id);
  if (!data.user) return null;
  return { id: data.user.id, confirmada: Boolean(data.user.email_confirmed_at), nombre: data.user.user_metadata?.full_name as string | undefined };
}

async function mandarCodigo(email: string, nombre?: string | null): Promise<Resultado> {
  const { data, error } = await createServiceClient().auth.admin.generateLink({ type: "magiclink", email });
  const codigo = data?.properties?.email_otp;
  if (error || !codigo) {
    await anotarError({ error: error ?? new Error("generateLink sin email_otp"), origen: "servidor", donde: "registro:codigo" });
    return { ok: false, error: "No pudimos generar el código. Intenta de nuevo en un momento." };
  }
  try {
    await enviarCodigoDeConfirmacion({ to: email, codigo, nombre });
  } catch (e) {
    await anotarError({ error: e, origen: "servidor", donde: "registro:correo" });
    return { ok: false, error: "No pudimos enviar el correo. Revisa la dirección o intenta en unos minutos." };
  }
  return { ok: true };
}

export async function pedirCodigoDeRegistro(input: {
  nombre: string;
  email: string;
}): Promise<Resultado> {
  const nombre = input.nombre.trim().replace(/\s+/g, " ").slice(0, 80);
  const email = input.email.trim().toLowerCase();
  if (nombre.length < 2) return { ok: false, error: "Escribe tu nombre." };
  if (!CORREO_VALIDO.test(email) || email.length > 120) return { ok: false, error: "Ese correo no parece válido." };

  const ahora = Date.now();
  limpiar(ahora);
  const previo = ultimoCodigo.get(email);
  if (previo && ahora - previo < ESPERA_ENTRE_CODIGOS_MS) {
    return { ok: false, error: "Ya te mandamos un código. Espera unos segundos antes de pedir otro." };
  }

  const cuenta = await cuentaPorCorreo(email);
  if (cuenta?.confirmada) {
    return { ok: false, error: "Ese correo ya tiene una cuenta en Portex. Inicia sesión o recupera tu contraseña." };
  }

  const admin = createServiceClient().auth.admin;
  if (cuenta) {
    // Se registró antes y nunca confirmó: se actualiza el nombre y se reenvía.
    await admin.updateUserById(cuenta.id, { user_metadata: { full_name: nombre } });
  } else {
    const { error } = await admin.createUser({ email, email_confirm: false, user_metadata: { full_name: nombre } });
    if (error && !/already|registered|exists/i.test(error.message)) {
      await anotarError({ error: error, origen: "servidor", donde: "registro:crear" });
      return { ok: false, error: "No pudimos crear la cuenta. Intenta de nuevo en un momento." };
    }
  }

  ultimoCodigo.set(email, ahora);
  return mandarCodigo(email, nombre);
}

export async function confirmarRegistro(input: {
  email: string;
  codigo: string;
  password: string;
}): Promise<Resultado> {
  const email = input.email.trim().toLowerCase();
  const codigo = input.codigo.replace(/\D/g, "");
  if (!CORREO_VALIDO.test(email)) return { ok: false, error: "Ese correo no parece válido." };
  if (codigo.length < 6) return { ok: false, error: "Escribe el código completo que te llegó por correo." };
  if (input.password.length < 8) return { ok: false, error: "La contraseña debe tener al menos 8 caracteres." };

  const ahora = Date.now();
  limpiar(ahora);
  const cuenta = intentos.get(email) ?? { desde: ahora, n: 0 };
  cuenta.n += 1;
  intentos.set(email, cuenta);
  if (cuenta.n > INTENTOS_POR_HORA) {
    return { ok: false, error: "Demasiados intentos. Pide un código nuevo en un rato." };
  }

  const supabase = await createAuthServerClient();
  const { data, error } = await supabase.auth.verifyOtp({ email, token: codigo, type: "email" });
  if (error || !data.user) {
    return { ok: false, error: "Ese código no sirve: revisa que esté bien escrito o pide uno nuevo." };
  }

  // Con la sesión recién abierta, no con la clave de servicio: cambiar la
  // clave como administrador cierra todas las sesiones de la cuenta
  // (comprobado), y la persona terminaba en /login en vez de /onboarding.
  const { error: eClave } = await supabase.auth.updateUser({ password: input.password });
  if (eClave) {
    await anotarError({ error: eClave, origen: "servidor", donde: "registro:clave" });
    return { ok: false, error: "Tu correo quedó confirmado, pero no pudimos guardar la contraseña. Usa “Olvidé mi contraseña” para crear una." };
  }

  intentos.delete(email);
  await sendWelcomeEmail(email, data.user.user_metadata?.full_name as string | undefined).catch(() => {});
  return { ok: true };
}

export async function reenviarCodigoDeRegistro(input: { email: string }): Promise<Resultado> {
  const email = input.email.trim().toLowerCase();
  if (!CORREO_VALIDO.test(email)) return { ok: false, error: "Ese correo no parece válido." };

  const ahora = Date.now();
  limpiar(ahora);
  const previo = ultimoCodigo.get(email);
  if (previo && ahora - previo < ESPERA_ENTRE_CODIGOS_MS) {
    return { ok: false, error: "Espera unos segundos antes de pedir otro código." };
  }

  const cuenta = await cuentaPorCorreo(email);
  // Sin cuenta pendiente no se manda nada, pero se responde igual.
  if (!cuenta || cuenta.confirmada) return { ok: true };

  ultimoCodigo.set(email, ahora);
  return mandarCodigo(email, cuenta.nombre);
}
