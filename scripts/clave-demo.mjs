/**
 * Pone la clave de las cuentas demo, sin que la clave quede escrita en el repo.
 *
 *   node scripts/clave-demo.mjs           usa DEMO_PASSWORD de .env.local
 *   node scripts/clave-demo.mjs --rotar   genera una nueva, la guarda en
 *                                         .env.local y se la pone a las cuentas
 *
 * Los seeds (`supabase/seed_demo*.sql`) crean las cuentas con una clave al
 * azar y no la vuelven a tocar; esto es lo que deja entrar. Nunca imprime la
 * clave: quien la necesita la lee de su propio `.env.local`.
 *
 * Solo toca estas tres cuentas, y antes de cambiar nada comprueba que cada
 * una pertenezca a la organización demo: si la clave de servicio apunta a
 * otra base, no hace nada.
 */

import { randomBytes } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const RUTA_ENV = ".env.local";
const ORG_DEMO = "d0000000-0000-4000-a000-0000000000d0";
const CUENTAS = ["admin@portexdemo.cl", "conserje@portexdemo.cl", "residente@portexdemo.cl"];

function leerEnv() {
  let texto;
  try {
    texto = readFileSync(RUTA_ENV, "utf8");
  } catch {
    console.error(`No encontré ${RUTA_ENV}. Córrelo desde la raíz del proyecto.`);
    process.exit(1);
  }
  const env = {};
  for (const linea of texto.split(/\r?\n/)) {
    const limpia = linea.trim();
    if (!limpia || limpia.startsWith("#")) continue;
    const i = limpia.indexOf("=");
    if (i === -1) continue;
    env[limpia.slice(0, i).trim()] = limpia.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  return { texto, env };
}

const { texto, env } = leerEnv();
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const servicio = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !servicio) {
  console.error("Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en .env.local.");
  process.exit(1);
}

const rotar = process.argv.includes("--rotar");
let clave = env.DEMO_PASSWORD;
if (rotar) {
  clave = "Demo-" + randomBytes(12).toString("base64url");
} else if (!clave) {
  console.error("Falta DEMO_PASSWORD en .env.local. Agrégala, o corre con --rotar para generar una.");
  process.exit(1);
}

const db = createClient(url, servicio, { auth: { persistSession: false } });

// Las cuentas, buscadas por correo y confirmadas como del demo.
const { data: lista, error } = await db.auth.admin.listUsers({ perPage: 1000 });
if (error) {
  console.error("No pude listar usuarios:", error.message);
  process.exit(1);
}

const encontradas = [];
for (const correo of CUENTAS) {
  const u = lista.users.find((x) => x.email?.toLowerCase() === correo);
  if (!u) {
    console.warn(`· ${correo}: no existe (¿falta correr su seed?), se salta.`);
    continue;
  }
  const { data: perfil } = await db.from("profiles").select("organization_id").eq("id", u.id).maybeSingle();
  if (perfil?.organization_id !== ORG_DEMO) {
    console.error(`✗ ${correo} no es de la organización demo. No cambio nada.`);
    process.exit(1);
  }
  encontradas.push({ correo, id: u.id });
}

if (encontradas.length === 0) {
  console.error("No hay cuentas demo que actualizar.");
  process.exit(1);
}

// Primero se guarda la clave nueva: si se cortara a la mitad, la que sirve
// es la que quedó en .env.local.
if (rotar) {
  const linea = `DEMO_PASSWORD=${clave}`;
  if (/^DEMO_PASSWORD=.*$/m.test(texto)) {
    writeFileSync(RUTA_ENV, texto.replace(/^DEMO_PASSWORD=.*$/m, linea));
  } else {
    appendFileSync(RUTA_ENV, (texto.endsWith("\n") ? "" : "\n") + linea + "\n");
  }
}

for (const { correo, id } of encontradas) {
  const { error: e } = await db.auth.admin.updateUserById(id, { password: clave });
  if (e) {
    console.error(`✗ ${correo}: ${e.message}`);
    process.exitCode = 1;
  } else {
    console.log(`✓ ${correo}`);
  }
}

console.log(rotar ? "Clave nueva guardada en .env.local (DEMO_PASSWORD)." : "Clave de DEMO_PASSWORD aplicada.");
