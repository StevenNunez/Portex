import type { CSSProperties } from "react";
import { redirect } from "next/navigation";
import { getDashboardStats, getHourlyActivity, getTodayShifts, getRecentActivity } from "@/lib/db";
import { getUserContext } from "@/lib/user-context";
import { JORNADA_MAXIMA_HORAS, getPresentStaff } from "@/lib/asistencia";
import { displayContext } from "@/lib/format";
import { IconArrowIn, IconArrowOut, IconParcel, IconCar } from "@/components/icons";
import type { ActivityRow } from "@/lib/db";
import AddResidenteButton from "@/components/admin/AddResidenteButton";
import DashboardSearch from "@/components/admin/DashboardSearch";

export const revalidate = 0;

function fmt(n: number) { return n.toLocaleString("es-CL"); }

function initials(name: string) {
  return name.split(" ").slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function horaChile(iso: string) {
  return new Date(iso).toLocaleTimeString("es-CL", {
    timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hour12: false,
  });
}

/** Una persona del equipo en la tarjeta del resumen. */
function FilaPersonal({ nombre, detalle, adentro = false }: { nombre: string; detalle: string; adentro?: boolean }) {
  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 10,
      padding: "8px 10px", borderRadius: 8,
      background: adentro ? "oklch(0.97 0.03 145)" : "var(--px-paper)",
      border: `1px solid ${adentro ? "oklch(0.88 0.07 145)" : "var(--px-line2)"}`,
    }}>
      <div style={{
        width: 30, height: 30, borderRadius: 16,
        background: adentro ? "oklch(0.90 0.07 145)" : "var(--px-line)",
        color: adentro ? "oklch(0.35 0.12 145)" : "var(--px-ink2)",
        display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: 11, fontWeight: 700, flexShrink: 0,
      }}>
        {initials(nombre)}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {nombre}
        </div>
        <div style={{ fontSize: 12, color: "var(--px-mid)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {detalle.charAt(0).toUpperCase() + detalle.slice(1)}
        </div>
      </div>
      {adentro && (
        <span style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--px-ok)", flexShrink: 0 }} />
      )}
    </div>
  );
}

function dirColor(type: string) {
  if (type === "in" || type === "delivery" || type === "provider") return "var(--px-ok)";
  if (type === "out") return "var(--px-alert)";
  return "var(--px-ink2)";
}

function DirIcon({ type, size = 14 }: { type: string; size?: number }) {
  if (type === "out") return <IconArrowOut size={size} />;
  if (type === "parcel") return <IconParcel size={size} />;
  if (type === "vehicle") return <IconCar size={size} />;
  return <IconArrowIn size={size} />;
}

function typeLabel(type: string) {
  const map: Record<string, string> = {
    in: "Ingreso", out: "Salida", parcel: "Encomienda",
    vehicle: "Vehículo", delivery: "Delivery", provider: "Proveedor",
  };
  return map[type] ?? type;
}

export default async function AdminPage() {
  const ctx = await getUserContext();
  if (!ctx) redirect("/login");
  if (!ctx.buildingId) redirect("/onboarding");

  const { buildingId } = ctx;
  const today = new Date();
  const todayLabel = today
    .toLocaleDateString("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long" })
    .replace(/^./, (c) => c.toUpperCase());

  const [stats, hourly, shifts, activity, presentesTodos] = await Promise.all([
    getDashboardStats(buildingId),
    getHourlyActivity(buildingId),
    getTodayShifts(buildingId),
    getRecentActivity(8, buildingId),
    getPresentStaff(buildingId),
  ]);

  const maxHourly = Math.max(...hourly.map((h) => Math.max(h.ingresos, h.salidas)), 1);
  // Antes se preguntaba `maxHourly === 1`: con un solo ingreso en el día —o
  // uno por barra, que es lo normal a primera hora— el gráfico decía "sin
  // movimientos" al lado de un "1 ingreso hoy".
  const hayMovimientos = hourly.some((h) => h.ingresos + h.salidas > 0);

  // Quién está adentro de verdad: las jornadas abiertas, lo mismo que ve la
  // portería. Antes esta tarjeta solo miraba los turnos programados y decía
  // "sin turnos activos" con el conserje trabajando en la portería. Una
  // jornada de más de 16 horas es una salida sin marcar: no cuenta como
  // presente, se avisa aparte.
  const presentes = presentesTodos.filter((p) => p.minutosDentro <= JORNADA_MAXIMA_HORAS * 60);
  const sinSalida = presentesTodos.length - presentes.length;
  const enEdificio = new Set(presentes.map((p) => p.staff.name));
  const turnosPendientes = shifts.filter((s) => !enEdificio.has(s.staff.name) && s.status !== "completado");

  const kpis = [
    {
      label: "INGRESOS HOY",
      value: fmt(stats.ingresos),
      note: stats.salidas > 0 ? `${stats.salidas} salidas` : "sin salidas",
      color: "var(--px-ok)",
      href: "/admin/reportes",
    },
    {
      label: "RESIDENTES ACTIVOS",
      value: fmt(stats.activeResidents),
      note: stats.totalResidents - stats.activeResidents > 0
        ? `${stats.totalResidents - stats.activeResidents} pendientes`
        : `${stats.totalResidents} en padrón`,
      color: stats.totalResidents - stats.activeResidents > 0 ? "var(--px-alert)" : "var(--px-mid)",
      href: "/admin/residentes",
    },
    {
      label: "ENCOMIENDAS HOY",
      value: fmt(stats.encomiendas),
      note: stats.pendientes > 0 ? `${stats.pendientes} sin retirar` : "al día",
      color: stats.pendientes > 0 ? "var(--px-alert)" : "var(--px-ok)",
      href: "/admin/encomiendas",
    },
    {
      label: "VEHÍCULOS HOY",
      value: fmt(stats.vehiculos),
      note: stats.vehiculos > 0 ? "registrados hoy" : "sin registros",
      color: "var(--px-mid)",
      href: "/admin/vehiculos",
    },
    {
      label: "TOTAL MOVIMIENTOS",
      value: fmt(stats.ingresos + stats.salidas + stats.encomiendas + stats.vehiculos),
      note: "acumulado hoy",
      color: "var(--px-mid)",
      href: "/admin/reportes",
    },
  ];

  return (
    <>
      {/* Header */}
      <header className="px-head px-head-fila">
        <div>
          <div style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-mid)", letterSpacing: "0.08em" }}>
            {todayLabel.toUpperCase()}
          </div>
          <h1 style={{ margin: "4px 0 0", fontWeight: 600, letterSpacing: "-0.025em" }}>
            Panel de control
          </h1>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <DashboardSearch />
          <AddResidenteButton />
        </div>
      </header>

      <div style={{ flex: 1, padding: "24px clamp(16px, 4vw, 32px)", display: "flex", flexDirection: "column", gap: 20, overflow: "auto" }}>

        {/* KPI row */}
        <div
          className="px-grid"
          style={{
            "--cols": "repeat(5, 1fr)",
            "--cols-tablet": "repeat(3, 1fr)",
            "--cols-movil": "repeat(2, 1fr)",
          } as CSSProperties}
        >
          {kpis.map((k) => (
            <a
              key={k.label}
              href={k.href}
              style={{
                background: "white", border: "1px solid var(--px-line)", borderRadius: 10,
                padding: "14px 16px", textDecoration: "none", color: "inherit",
                display: "block",
              }}
            >
              <div style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, letterSpacing: "0.08em", color: "var(--px-mid)" }}>
                {k.label}
              </div>
              <div style={{ fontSize: 30, fontWeight: 600, letterSpacing: "-0.025em", marginTop: 2 }}>
                {k.value}
              </div>
              <div style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: k.color, marginTop: 2 }}>
                {k.note}
              </div>
            </a>
          ))}
        </div>

        {/* Chart + Shifts */}
        <div className="px-grid" style={{ "--cols": "1.6fr 1fr", "--gap": "16px", minHeight: 260 } as CSSProperties}>

          {/* Hourly bar chart */}
          <div style={{
            background: "white", border: "1px solid var(--px-line)", borderRadius: 12,
            padding: "16px 20px", display: "flex", flexDirection: "column",
          }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>Flujo de personas</div>
                <div style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-mid)" }}>
                  HOY · POR HORA
                </div>
              </div>
              <div style={{ display: "flex", gap: 14, fontSize: 11, fontFamily: "var(--font-jetbrains-mono)", color: "var(--px-mid)" }}>
                <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: "var(--px-ok)", display: "inline-block" }} />
                  INGRESOS
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: "var(--px-alert)", display: "inline-block" }} />
                  SALIDAS
                </span>
              </div>
            </div>

            {!hayMovimientos ? (
              <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <span style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-mid)" }}>
                  Sin movimientos registrados hoy
                </span>
              </div>
            ) : (
              // Alto mínimo: en el teléfono la tarjeta va sola y no hereda
              // el alto de la fila, y las barras —que se miden en %— quedaban
              // en una raya.
              <div style={{ flex: 1, minHeight: 150, marginTop: 14, display: "flex", alignItems: "flex-end", gap: 6 }}>
                {hourly.map((h) => (
                  <div key={h.hour} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4, height: "100%", justifyContent: "flex-end" }}>
                    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "center", gap: 3, height: "85%", width: "100%" }}>
                      {/* Barras que se angostan en el teléfono: con 13px fijos,
                          doce horas no cabían en 320px y el gráfico se salía. */}
                      <div style={{
                        flex: 1, maxWidth: 13,
                        height: h.ingresos > 0 ? `${(h.ingresos / maxHourly) * 100}%` : "2px",
                        background: "var(--px-ok)", borderRadius: "3px 3px 0 0", minHeight: 2,
                      }} />
                      <div style={{
                        flex: 1, maxWidth: 13,
                        height: h.salidas > 0 ? `${(h.salidas / maxHourly) * 100}%` : "2px",
                        background: "var(--px-alert)", borderRadius: "3px 3px 0 0", opacity: 0.85, minHeight: 2,
                      }} />
                    </div>
                    <div style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-mid)" }}>
                      {String(h.hour).padStart(2, "0")}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Personal: quién está adentro y quién viene */}
          <div style={{
            background: "white", border: "1px solid var(--px-line)", borderRadius: 12,
            padding: "16px 20px", display: "flex", flexDirection: "column",
          }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>Personal en el edificio</div>
                <div style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-mid)" }}>
                  {presentes.length > 0 ? `${presentes.length} ADENTRO AHORA` : "NADIE ADENTRO AHORA"}
                  {turnosPendientes.length > 0 ? ` · ${turnosPendientes.length} POR LLEGAR` : ""}
                </div>
              </div>
              <a href="/admin/asistencia" style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-mid)", textDecoration: "none" }}>
                Asistencia →
              </a>
            </div>

            {presentes.length === 0 && turnosPendientes.length === 0 ? (
              <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <div style={{ textAlign: "center" }}>
                  <div style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-mid)", marginBottom: 8 }}>
                    Sin turnos para hoy
                  </div>
                  <a href="/admin/turnos" style={{
                    fontSize: 12, color: "var(--px-ink2)", textDecoration: "none",
                    border: "1px solid var(--px-line)", borderRadius: 6, padding: "5px 10px",
                    fontFamily: "var(--font-inter-tight), Inter, system-ui, sans-serif",
                  }}>
                    + Crear turno
                  </a>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, overflowY: "auto" }}>
                {presentes.slice(0, 5).map((p) => (
                  <FilaPersonal
                    key={p.id}
                    nombre={p.staff.name}
                    detalle={`${p.staff.role} · adentro desde ${horaChile(p.checked_in_at)}`}
                    adentro
                  />
                ))}
                {turnosPendientes.slice(0, Math.max(0, 5 - presentes.length)).map((s) => (
                  <FilaPersonal
                    key={s.id}
                    nombre={s.staff.name}
                    detalle={`Turno ${s.start_time.slice(0, 5)} – ${s.end_time.slice(0, 5)}${s.location ? ` · ${s.location}` : ""}`}
                  />
                ))}
              </div>
            )}

            {sinSalida > 0 && (
              <a href="/admin/asistencia" style={{
                marginTop: 10, fontSize: 12, color: "oklch(0.45 0.12 60)", textDecoration: "none",
                background: "oklch(0.97 0.04 75)", border: "1px solid oklch(0.86 0.09 75)",
                borderRadius: 8, padding: "7px 10px",
              }}>
                {sinSalida === 1 ? "1 jornada quedó sin salida marcada" : `${sinSalida} jornadas quedaron sin salida marcada`} · revisar →
              </a>
            )}
          </div>
        </div>

        {/* Activity feed */}
        <div style={{ background: "white", border: "1px solid var(--px-line)", borderRadius: 12, padding: "14px 20px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>Última actividad</span>
            <a href="/admin/reportes" style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-mid)", textDecoration: "none" }}>
              Ver reportes →
            </a>
          </div>

          {activity.length === 0 ? (
            <div style={{ padding: "20px 0", fontFamily: "var(--font-jetbrains-mono)", fontSize: 12, color: "var(--px-mid)" }}>
              Sin actividad registrada hoy.
            </div>
          ) : (
            activity.map((a: ActivityRow, i: number) => (
              <div key={a.id} className="px-actividad" style={{
                borderTop: i ? "1px solid var(--px-line2)" : "none",
              }}>
                <span style={{ color: dirColor(a.type), display: "flex" }}>
                  <DirIcon type={a.type} size={14} />
                </span>
                <span style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-mid)" }}>
                  {new Date(a.recorded_at).toLocaleTimeString("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hour12: false })}
                </span>
                <span style={{
                  fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, letterSpacing: "0.05em",
                  padding: "2px 6px", borderRadius: 4,
                  background: "var(--px-line2)", color: "var(--px-mid)",
                }}>
                  {typeLabel(a.type).toUpperCase()}
                </span>
                <div style={{ fontSize: 13, minWidth: 0 }}>
                  <span style={{ fontWeight: 500 }}>{a.who}</span>
                  {a.context && <span style={{ color: "var(--px-mid)", marginLeft: 8, fontSize: 12 }}>{displayContext(a.context)}</span>}
                </div>
                <span style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-ink2)", whiteSpace: "nowrap" }}>
                  {a.unit ?? "—"}
                </span>
              </div>
            ))
          )}
        </div>

      </div>
    </>
  );
}
