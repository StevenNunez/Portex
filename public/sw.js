// Portex · service worker de los avisos.
// Muestra la alerta aunque la pantalla esté bloqueada: al residente cuando
// alguien lo espera en portería, y al conserje cuando un vecino pide acceso
// a la app desde el cartel del edificio.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Chrome no ofrece instalar la app si el service worker no tiene un handler
// de fetch. No interceptamos nada —Portex necesita datos frescos, no una
// copia vieja de la portería—, pero el handler tiene que existir.
self.addEventListener("fetch", () => {});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Portex", body: event.data ? event.data.text() : "" };
  }

  const title = data.title || "Portex";

  // Alguien esperando en la puerta no es lo mismo que un aviso de encomienda.
  // Para eso vibra más fuerte y más rato, y la alerta se queda en pantalla
  // hasta que la toquen.
  const urgente = data.requireInteraction === true;
  // Un aviso que cierra otro ("ya lo autorizó Ana") lo reemplaza sin sonar.
  const silencioso = data.silent === true;

  const options = {
    body: data.body || "",
    // El idioma de la alerta. El texto de Portex ya va en castellano; esto le
    // dice al sistema cómo leerla (lectores de pantalla, dictado). Lo que el
    // teléfono agrega por su cuenta —"from Portex", "ahora"— sale en el
    // idioma del teléfono y no lo controla ninguna página web.
    lang: "es-CL",
    dir: "ltr",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: data.tag || "portex",
    renotify: !silencioso,
    requireInteraction: urgente && !silencioso,
    // El sonido de una notificación web lo elige el sistema operativo: no se
    // puede mandar un tono propio. La vibración sí es nuestra, y en un
    // teléfono en silencio —que es como anda medio mundo— es lo único que se
    // siente. El timbre de verdad lo toca la app al abrirse (lib/timbre.ts).
    silent: silencioso,
    data: {
      url: data.url || "/residente",
      requestId: data.requestId || null,
      visitante: data.visitante || null,
    },
  };
  // Con `silent` el navegador rechaza la vibración: va solo en los que suenan.
  if (!silencioso) {
    options.vibrate = urgente ? [400, 150, 400, 150, 400, 150, 600] : [200, 100, 200];
  }
  // Autorizar o no desde la misma alerta (Android). El iPhone no muestra
  // botones: ahí el toque abre la app, como siempre.
  if (Array.isArray(data.actions) && data.actions.length > 0) {
    options.actions = data.actions.slice(0, 2);
  }

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      // El punto rojo en el ícono, como cualquier app. Acá va sin número: el
      // service worker no sabe cuántas cosas hay esperando. Cuando la persona
      // abre Portex, la app lo reemplaza por la cuenta exacta y lo limpia al
      // resolverse. Sirve sobre todo cuando la notificación se deslizó sin
      // querer: el punto se queda igual.
      // Un aviso que cierra algo (la encomienda ya se retiró) no lo prende.
      data.badge !== false && self.navigator.setAppBadge
        ? self.navigator.setAppBadge().catch(() => {})
        : Promise.resolve(),
      // Si la pantalla está abierta —la portería es un kiosco que no se
      // cierra nunca—, además de la alerta se le avisa a la página para que
      // traiga los datos nuevos sin que nadie tenga que recargar.
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
        for (const client of list) client.postMessage({ tipo: "portex:push", url: options.data.url });
      }),
    ])
  );
});

/**
 * Abre Portex en `url`, o trae al frente la ventana que ya estaba abierta.
 * Cualquier ventana de Portex sirve: antes solo se reconocían las del
 * residente, y al conserje le abría una pestaña nueva encima de la portería.
 */
function abrirPortex(url) {
  return self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const client of list) {
      if ("focus" in client) {
        if ("navigate" in client) client.navigate(url);
        return client.focus();
      }
    }
    return self.clients.openWindow(url);
  });
}

/**
 * "Autorizar" / "No autorizar" tocado en la alerta del citófono. Responde con
 * la sesión del teléfono y deja en su lugar cómo quedó, sin sonar. Si algo
 * falla —la sesión venció, otro ya respondió—, abre la app para que la
 * persona vea qué pasó: no se queda creyendo que autorizó.
 */
function responderDesdeAviso(notificacion, decision) {
  const d = notificacion.data || {};
  const quien = d.visitante || "La visita";
  const url = d.url || "/residente";

  return fetch("/api/citofono/responder", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requestId: d.requestId, decision }),
  })
    .then((r) => r.json().catch(() => ({ ok: false })))
    .then((res) => {
      if (!res.ok) return abrirPortex(url);
      return Promise.all([
        self.registration.showNotification(
          decision === "aprobada" ? `${quien} · autorizado` : `${quien} · no autorizado`,
          {
            body: decision === "aprobada" ? "Le avisamos a la portería: ya puede subir." : "Le avisamos a la portería que no suba.",
            lang: "es-CL",
            dir: "ltr",
            icon: "/icon-192.png",
            badge: "/icon-192.png",
            tag: notificacion.tag,
            silent: true,
            data: { url },
          }
        ),
        // Si la app está abierta en otra parte, que se entere sin recargar.
        self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
          for (const client of list) client.postMessage({ tipo: "portex:push", url });
        }),
      ]);
    })
    .catch(() => abrirPortex(url));
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/residente";

  if (event.action === "aprobar" || event.action === "rechazar") {
    event.waitUntil(
      responderDesdeAviso(event.notification, event.action === "aprobar" ? "aprobada" : "rechazada")
    );
    return;
  }

  event.waitUntil(abrirPortex(url));
});
