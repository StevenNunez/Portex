import { respondAccessRequest } from "@/app/citofono-actions";

/**
 * "Autorizar" y "No autorizar" desde la notificación del citófono.
 *
 * Los botones los atiende el service worker (`public/sw.js`), que no puede
 * llamar una server action: llama acá con la cookie de sesión del teléfono.
 * Todo lo demás —que la solicitud sea de tu departamento, que siga
 * pendiente, avisar a los demás teléfonos— es la misma función que usa la
 * app, así que no hay un segundo camino que pueda quedar desfasado.
 *
 * Solo se acepta desde el mismo sitio: la cookie sola no basta, porque otra
 * página podría intentar responder por ti.
 */
export async function POST(pedido: Request) {
  const origen = pedido.headers.get("origin");
  const host = pedido.headers.get("x-forwarded-host") ?? pedido.headers.get("host");
  let mismoSitio = false;
  try {
    mismoSitio = !!origen && !!host && new URL(origen).host === host;
  } catch {
    mismoSitio = false;
  }
  if (!mismoSitio) {
    return Response.json({ ok: false, error: "Origen no permitido" }, { status: 403 });
  }

  let datos: unknown;
  try {
    datos = await pedido.json();
  } catch {
    return Response.json({ ok: false, error: "Pedido inválido" }, { status: 400 });
  }

  const { requestId, decision } = (datos ?? {}) as { requestId?: unknown; decision?: unknown };
  if (
    typeof requestId !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(requestId) ||
    (decision !== "aprobada" && decision !== "rechazada")
  ) {
    return Response.json({ ok: false, error: "Pedido inválido" }, { status: 400 });
  }

  const res = await respondAccessRequest(requestId, decision);
  return Response.json(res, { status: res.ok ? 200 : res.error === "No autenticado" ? 401 : 409 });
}
