<div align="center">

<img src="public/icon-192.png" width="88" alt="Portex" />

# PORTEX

**El conserje no necesita otro software. Necesita que le crean.**

Control de acceso y operación diaria para condominios y edificios en Chile.

Un producto de **[Teo Labs](https://www.teolabs.app)** ® · [portex.teolabs.app](https://portex.teolabs.app)

</div>

---

## De qué se trata

Son las once de la noche. Suena el timbre en el 1204 y una voz dice que viene a dejar algo.
El residente no sabe quién es. El conserje tampoco: anota un nombre que no puede comprobar en
un cuaderno que nadie va a leer, y decide solo si esa persona sube o no.

Al otro día alguien reclama que le robaron una encomienda. La respuesta está en ese cuaderno,
con una letra que no se entiende, en una página que quizás se mojó.

El problema no es el cuaderno. Es lo que el cuaderno no puede responder:

> ¿Quién autorizó que subiera la persona que entró anoche al 1204?
> ¿Quién retiró el paquete de Chilexpress, y lo hizo con el código o "porque era la vecina"?
> ¿Cuántas horas trabajó el jardinero este mes, y cuántas veces llegó tarde?
> ¿Supieron todos los departamentos que mañana cortan el agua?
> ¿Qué estacionamientos de visita están libres ahora mismo?

**Portex responde esas preguntas.** Reemplaza el cuaderno de portería, las planillas en Excel
y los grupos de WhatsApp con un solo sistema donde conserje, administrador y residente trabajan
sobre los mismos datos, y donde cada ingreso queda con su RUT, su hora y quién lo autorizó.

---

## Lo que hace

**Portería (conserje, en la tablet)**

| Módulo | Qué hace |
|---|---|
| **Control de acceso** | Cinco botones grandes: Visita, Entrega, Proveedor, Salida y Escanear. El RUT es la identidad: si la persona ya vino antes, aparece su nombre y el departamento al que va. |
| **Citófono digital** | Si la visita no viene anunciada, se le avisa al departamento y suena el teléfono del residente. Entra solo si la unidad autoriza, y queda escrito quién autorizó. |
| **Pase con QR** | La visita anunciada trae su QR; se escanea con la cámara o se dicta un código de 6 dígitos si la cámara falla. |
| **Encomiendas** | Se reciben a nombre del departamento, al residente le llega el aviso con su código de retiro y se entregan contra código o QR. Si se entregan sin código, queda escrito. |
| **Vehículos y estacionamientos** | Patentes registradas, estacionamientos de residente y de visita con su estado, incluidos los que un residente presta mientras no usa el suyo. |
| **Asistencia del personal** | Jardinero, aseo y mantención marcan entrada y salida con su RUT en la misma tablet. |

**Administración (panel web)**

| Módulo | Qué hace |
|---|---|
| **Resumen del día** | Ingresos, salidas, encomiendas, vehículos, flujo por hora, personal en turno y última actividad. |
| **Padrón de residentes** | Multi-torre, integrantes del hogar y mascotas que declara cada departamento. Se importa desde Excel (.xlsx o .csv) y se **exporta** cuando quieras. |
| **Acceso de residentes** | Invitación por correo uno a uno o en masa, y un **cartel con QR** para el ascensor: el vecino se registra solo y el conserje lo aprueba. |
| **Personal y turnos** | Ficha de cada persona con contacto de emergencia, programación de turnos e invitación del conserje por correo. |
| **Asistencia** | Horas trabajadas y atrasos contra el turno, exportables a Excel. |
| **Avisos del edificio** | Corte de agua, ascensor en mantención: se publica y les suena el teléfono a todos los residentes (o a una unidad). |
| **Visitantes frecuentes y reportes** | Quién viene seguido, y la bitácora de 7, 30 o 90 días descargable en Excel, con tildes y ñ correctas. |

**Residente (app en el teléfono)**

| Módulo | Qué hace |
|---|---|
| **Visitas** | Anuncia a quien viene con nombre, RUT y nota, y le manda el pase QR. Autoriza o rechaza desde el teléfono a quien llega sin aviso. |
| **Mi depto** | Encomiendas pendientes con su código, su estacionamiento y sus vehículos, avisos del edificio, y el perfil del hogar (integrantes y mascotas). |
| **App instalable** | Es una PWA: se agrega a la pantalla de inicio sin pasar por la tienda. En iPhone la app explica el gesto exacto (Compartir → Agregar a inicio), porque Apple solo permite notificaciones así. |

**Lo que todavía no hace** (y la landing lo marca como "En el plan"): panel multi-edificio,
pautas de aseo, jardinería y mantención, y seguir registrando en portería sin internet.

---

## El recorrido de una visita

```
  Residente      ──►  anuncia a su visita desde el teléfono: nombre, RUT y nota.
        │             Portex genera un pase con QR y un código de 6 dígitos.
        │
  Portería       ──►  la visita llega; el conserje escanea el QR (o dicta el código).
        │             Sin pase: digita el RUT y Portex le avisa al departamento.
        │
  Citófono       ──►  suena el teléfono del residente: "Juan Pérez está en portería".
        │             Autoriza o rechaza con un toque.
        │
  Bitácora       ──►  queda el ingreso con RUT, hora, unidad y QUIÉN autorizó.
        │
  Salida         ──►  el conserje marca la salida de la visita.
        │
  Administración ──►  el ingreso aparece en el resumen del día y en los reportes,
                      descargables en Excel.
```

Una sola acción para cada persona, y un registro que aguanta que le pregunten.

---

## Las decisiones que sostienen el sistema

**1. El RUT es la identidad, no un campo más.**
Con él, Portex reconoce a quien ya vino antes y el conserje se ahorra escribir. Si el dígito
verificador no cuadra, la pantalla se lo advierte al conserje antes de registrar.

**2. Se registra quién autorizó, no solo quién entró.**
Esa es la diferencia con el cuaderno: cuando alguien reclama, la bitácora dice qué unidad
dejó subir a esa persona y quién del departamento lo aprobó.

**3. Cada pantalla hace una sola cosa.**
Portex lo usa gente que no eligió trabajar con computadores: el conserje del turno de noche,
el residente de 78 años. Por eso la portería son cinco botones grandes y cada flujo se
resuelve con un toque.

**4. Los edificios están separados en la base de datos, no solo en la aplicación.**
Todas las tablas tienen RLS en modo "negar todo". El navegador no lee la base directo: cada
acción del servidor vuelve a preguntar qué edificio y qué rol tiene esa sesión antes de tocar
un dato. Un residente no ve el padrón ni a sus vecinos.

**5. Todo correo sale de la app, con la cara de Portex.**
Invitaciones, código de confirmación de cuenta, recuperación de clave, bienvenida y avisos
de error salen de nuestro SMTP con plantillas que viven en el repositorio, no en el panel de
Supabase. Así se pueden revisar, no dependen del tope de envíos de Supabase y ningún enlace
apunta al dominio equivocado.

---

## Stack

| Capa | Tecnología |
|---|---|
| Aplicación | Next.js 16 (App Router), React 19, TypeScript estricto. Sin librerías de UI: cada pantalla está dibujada para su trabajo |
| Base de datos | PostgreSQL en Supabase, con RLS en todas las tablas |
| Autenticación | Supabase Auth; el registro se confirma con un código propio enviado por nuestro correo |
| Notificaciones | Web Push con VAPID (`web-push`) y service worker propio |
| Correo | Nodemailer sobre SMTP (Zoho o un relay como Brevo) |
| QR | Lectura con `jsqr` desde la cámara |
| Excel | `read-excel-file` para importar; CSV con `;` y BOM para que Excel en Chile lo abra bien |
| Registro de errores | Tabla `errores` agrupada por huella, aviso por correo la primera vez |
| Pruebas | Vitest y GitHub Actions |
| Despliegue | Vercel |

---

## Puesta en marcha

```bash
npm install
cp .env.example .env.local     # cada variable está explicada ahí
npx next dev --port 3010
```

Necesitas un proyecto de **Supabase**. El esquema y las migraciones están en `supabase/` y
**no se aplican solas**: se corren a mano en el SQL Editor, en este orden: `schema.sql` →
`migration_v2` → `migration_v3` → `rls_policies.sql` → `migration_v4` … `migration_v17`.
Cada archivo explica arriba por qué existe.

El edificio de demostración (Mirador del Parque, con administradora, conserje y residente) se
carga con los `seed_demo*.sql`. La clave de esas cuentas no está en el repositorio: la pone
`node scripts/clave-demo.mjs` desde `DEMO_PASSWORD` (o `--rotar` para generar una nueva).

```bash
npm test             # Vitest
npm run typecheck    # tsc --noEmit
npm run lint         # ESLint
npm run build        # build de producción
```

Las pruebas cubren lo que no se ve hasta que se rompe: el "hoy" en hora de Chile (turnos de
noche y cambio de horario), el dígito verificador del RUT, que un lector real lea los QR que
genera la app, el formato de unidades del padrón, la lectura de CSV de Excel y, sobre todo,
que **ninguna acción de portería o de administración toque la base si la llama un residente o
alguien sin sesión**.

---

## Estructura

```
src/
├── app/
│   ├── page.tsx            la landing
│   ├── conserje/           la portería (tablet)
│   ├── admin/              el panel: residentes, personal, turnos, asistencia, encomiendas,
│   │                       vehículos, estacionamientos, visitantes, avisos, reportes, config
│   ├── residente/          la app del residente
│   ├── register/ login/    registro con código, ingreso y recuperación de clave
│   ├── invitacion/ unirme/ entrada por invitación y por el cartel QR del ascensor
│   ├── onboarding/         alta del edificio
│   ├── api/errores/        recibe los errores que ve una persona en pantalla
│   └── *-actions.ts        acciones del servidor, una por dominio (portería, citófono,
│                           encomiendas, personal, registro…)
├── components/             pantallas por rol (admin/, conserje/, residente/) y piezas comunes
├── lib/                    reglas del negocio: RUT, fechas en hora de Chile, QR, permisos,
│                           correo, push, registro de errores
├── proxy.ts                protege las rutas según la sesión
└── instrumentation.ts      atrapa los errores del servidor que nadie atrapó

supabase/                   esquema, migraciones en orden y datos del demo
public/sw.js                service worker: notificaciones e instalación
```

---

## Despliegue

La app corre en **Vercel** y la base en **Supabase**.

1. Importa el repositorio en Vercel.
2. Carga en Vercel las variables de `.env.example`: Supabase, `NEXT_PUBLIC_APP_URL` con el
   dominio real, las claves VAPID y el SMTP (`EMAIL_*`).
3. Aplica las migraciones en Supabase, en orden.
4. En Supabase → Authentication → URL Configuration, pon el dominio real como Site URL.
5. Las claves VAPID se generan una sola vez (`npx web-push generate-vapid-keys`): si se
   cambian, todos los residentes tienen que volver a activar las notificaciones.

---

## Seguridad

- `.env.local` y similares **nunca** se suben al repositorio; las variables viven en Vercel.
- `SUPABASE_SERVICE_ROLE_KEY` se usa solo en el servidor (`server-only`). Es la única llave
  que salta la RLS, y cada consulta que la usa filtra por edificio.
- El rol y el edificio de una cuenta no se pueden cambiar desde el navegador: la invitación
  vive en `app_metadata`, que solo escribe el servidor.
- Las acciones que se pueden llamar sin sesión (registro, código, recuperación de clave,
  aviso de errores) tienen freno por correo o por IP, y la recuperación nunca dice si un
  correo tiene cuenta.
- Los errores de producción quedan en la tabla `errores` y avisan por correo la primera vez
  que aparecen; anotar un error nunca provoca un segundo error.

---

<div align="center">

Construido por **[Teo Labs](https://www.teolabs.app)** ® desde La Serena, Chile.

*Para que en portería nadie suba sin que alguien lo sepa.*

</div>
