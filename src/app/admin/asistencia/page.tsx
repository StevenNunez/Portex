import type { CSSProperties } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getUserContext } from "@/lib/user-context";
import { daysAgoInChile } from "@/lib/fecha";
import { formatRut } from "@/lib/rut";
import {
  JORNADA_MAXIMA_HORAS,
  formatoDuracion,
  getAttendanceSince,
  getPresentStaff,
  minutosTrabajados,
  resumenPorPersona,
} from "@/lib/asistencia";
import CloseAttendanceButton from "@/components/admin/CloseAttendanceButton";
import ExportAsistenciaCsvButton from "@/components/admin/ExportAsistenciaCsvButton";

export const revalidate = 0;

const PERIODOS = [
  { dias: 7, label: "7 días" },
  { dias: 30, label: "30 días" },
  { dias: 90, label: "90 días" },
] as const;

/** "18 ago" para una marca que no es de hoy. */
function diaCorto(iso: string) {
  return new Date(iso).toLocaleDateString("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short" });
}

function hora(iso: string) {
  return new Date(iso).toLocaleTimeString("es-CL", { timeZone: "America/Santiago",
    hour: "2-digit", minute: "2-digit", hour12: false,
  });
}

function fecha(d: string) {
  return new Date(d + "T12:00:00").toLocaleDateString("es-CL", { timeZone: "America/Santiago",
    weekday: "short", day: "numeric", month: "short",
  });
}

function initials(name: string) {
  return name.split(" ").slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("");
}

const COL = "150px 1fr 100px 100px 110px 120px 1fr";

export default async function AsistenciaPage({
  searchParams,
}: {
  searchParams: Promise<{ dias?: string }>;
}) {
  const ctx = await getUserContext();
  if (!ctx) redirect("/login");
  if (!ctx.buildingId) redirect("/onboarding");

  const { dias } = await searchParams;
  const periodo = PERIODOS.find((p) => String(p.dias) === dias) ?? PERIODOS[0];
  const desde = daysAgoInChile(periodo.dias);

  const [presentes, jornadas] = await Promise.all([
    getPresentStaff(ctx.buildingId),
    getAttendanceSince(ctx.buildingId, desde),
  ]);

  const resumen = resumenPorPersona(jornadas);
  const atrasos = jornadas.filter((j) => (j.late_minutes ?? 0) > 0).length;
  const minutosTotales = resumen.reduce((acc, r) => acc + r.minutos, 0);

  return (
    <>
      <header className="px-head">
        <div className="px-head-fila">
          <div>
            <div style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-mid)", letterSpacing: "0.08em" }}>
              ASISTENCIA · {presentes.filter((p) => p.minutosDentro <= JORNADA_MAXIMA_HORAS * 60).length} EN TURNO · {jornadas.length} JORNADAS · {atrasos} CON ATRASO
            </div>
            <h1 style={{ margin: "4px 0 0", fontWeight: 600, letterSpacing: "-0.025em" }}>
              Asistencia del personal
            </h1>
          </div>

          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <div style={{ display: "flex", border: "1px solid var(--px-line)", borderRadius: 8, overflow: "hidden" }}>
              {PERIODOS.map((p) => {
                const activo = p.dias === periodo.dias;
                return (
                  <Link
                    key={p.dias}
                    href={`/admin/asistencia?dias=${p.dias}`}
                    style={{
                      padding: "9px 13px", fontSize: 13,
                      fontWeight: activo ? 600 : 400, textDecoration: "none",
                      color: activo ? "var(--px-bone)" : "var(--px-mid)",
                      background: activo ? "var(--px-ink)" : "white",
                    }}
                  >
                    {p.label}
                  </Link>
                );
              })}
            </div>
            <ExportAsistenciaCsvButton
              rows={jornadas.map((j) => ({
                date: j.date,
                name: j.staff.name,
                role: j.staff.role,
                rut: j.staff.rut ? formatRut(j.staff.rut) : null,
                checkedIn: j.checked_in_at,
                checkedOut: j.checked_out_at,
                minutos: minutosTrabajados(j),
                late: j.late_minutes,
                early: j.early_leave_minutes,
                note: j.note,
              }))}
              buildingName={ctx.buildingName}
              days={periodo.dias}
            />
          </div>
        </div>
      </header>

      <div style={{ flex: 1, overflow: "auto", padding: "24px 32px", display: "flex", flexDirection: "column", gap: 24 }}>

        {/* ── En el edificio ahora ────────────────────────────────── */}
        <div style={{ background: "white", border: "1px solid var(--px-line)", borderRadius: 12, padding: "16px 20px" }}>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>
            En el edificio ahora
          </div>
          <div style={{ fontSize: 13, color: "var(--px-mid)", marginBottom: presentes.length ? 14 : 0 }}>
            Jornadas abiertas. Se cierran solas cuando la persona marca su salida en portería.
          </div>

          {presentes.length === 0 ? (
            <div style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 12, color: "var(--px-mid)", padding: "12px 0" }}>
              Nadie del personal tiene jornada abierta.
            </div>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              {presentes.map((p) => {
                const minutos = p.minutosDentro;
                // Más de 16 horas no es alguien trabajando: es una salida que
                // nadie marcó. Antes se mostraba igual que un turno normal
                // ("desde 17:01 · 2653h"), sin la fecha, como si estuviera ahí.
                const olvidada = minutos > JORNADA_MAXIMA_HORAS * 60;
                const dias = Math.floor(minutos / 1440);
                return (
                  <div
                    key={p.id}
                    style={{
                      display: "flex", alignItems: "center", gap: 12,
                      padding: "12px 14px", borderRadius: 10, minWidth: 300,
                      background: olvidada ? "oklch(0.97 0.04 75)" : "var(--px-paper)",
                      border: `1px solid ${olvidada ? "oklch(0.86 0.09 75)" : "var(--px-line2)"}`,
                    }}
                  >
                    <div style={{ width: 34, height: 34, borderRadius: 16, background: olvidada ? "oklch(0.62 0.13 65)" : "var(--px-ok)", color: "white", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 600, flexShrink: 0 }}>
                      {initials(p.staff.name)}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 500 }}>{p.staff.name}</div>
                      <div style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-mid)" }}>
                        {p.staff.role.toUpperCase()} · DESDE {olvidada ? `${diaCorto(p.checked_in_at).toUpperCase()} ` : ""}{hora(p.checked_in_at)}
                        {olvidada ? "" : ` · ${formatoDuracion(minutos)}`}
                      </div>
                      {olvidada && (
                        <div style={{ fontSize: 12, color: "oklch(0.45 0.12 60)", marginTop: 3 }}>
                          Sin salida marcada hace {dias >= 1 ? `${dias} ${dias === 1 ? "día" : "días"}` : formatoDuracion(minutos)}. Ciérrala con la hora en que se fue.
                        </div>
                      )}
                    </div>
                    <CloseAttendanceButton
                      attendanceId={p.id}
                      staffName={p.staff.name}
                      checkedInAt={p.checked_in_at}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ── Horas por persona ───────────────────────────────────── */}
        <div style={{ background: "white", border: "1px solid var(--px-line)", borderRadius: 12 }}>
          <div style={{ padding: "16px 20px 12px", borderBottom: "1px solid var(--px-line2)", display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>
              Horas por persona · <span style={{ color: "var(--px-mid)", fontWeight: 400 }}>últimos {periodo.dias} días</span>
            </div>
            <div style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-mid)" }}>
              TOTAL {formatoDuracion(minutosTotales)}
            </div>
          </div>

          {resumen.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", fontFamily: "var(--font-jetbrains-mono)", fontSize: 12, color: "var(--px-mid)" }}>
              Sin jornadas en este período.
            </div>
          ) : (
            <>
              <div className="px-tabla-head" style={{ "--cols": "1fr 130px 110px 110px 130px", "--pad": "8px 20px" } as CSSProperties}>
                <span>PERSONA</span>
                <span>HORAS</span>
                <span>JORNADAS</span>
                <span>ATRASOS</span>
                <span>SIN CERRAR</span>
              </div>
              {resumen.map((r, i) => (
                <div
                  key={r.staffId}
                  className="px-tabla-fila" style={{ "--cols": "1fr 130px 110px 110px 130px", "--pad": "11px 20px", borderBottom: i < resumen.length - 1 ? "1px solid var(--px-line2)" : "none" } as CSSProperties}
                >
                  <div data-l="PERSONA" style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                    <div style={{ width: 26, height: 26, borderRadius: 12, background: "var(--px-line)", color: "var(--px-ink2)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 600, flexShrink: 0 }}>
                      {initials(r.name)}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</div>
                      <div style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-mid)" }}>{r.role.toUpperCase()}</div>
                    </div>
                  </div>
                  <span data-l="HORAS" style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 13, fontWeight: 500 }}>
                    {formatoDuracion(r.minutos)}
                  </span>
                  <span data-l="JORNADAS" style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 12, color: "var(--px-ink2)" }}>{r.jornadas}</span>
                  <span data-l="ATRASOS" style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 12, color: r.atrasos > 0 ? "var(--px-alert)" : "var(--px-mid)" }}>
                    {r.atrasos > 0 ? `${r.atrasos} · ${formatoDuracion(r.minutosAtraso)}` : "—"}
                  </span>
                  <span data-l="SIN CERRAR" style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 12, color: r.abiertas > 0 ? "var(--px-alert)" : "var(--px-mid)" }}>
                    {r.abiertas > 0 ? `${r.abiertas} jornada${r.abiertas > 1 ? "s" : ""}` : "—"}
                  </span>
                </div>
              ))}
            </>
          )}
        </div>

        {/* ── Detalle de jornadas ─────────────────────────────────── */}
        <div style={{ background: "white", border: "1px solid var(--px-line)", borderRadius: 12 }}>
          <div style={{ padding: "16px 20px 12px", fontSize: 14, fontWeight: 600, borderBottom: "1px solid var(--px-line2)" }}>
            Jornadas
          </div>

          {jornadas.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", fontFamily: "var(--font-jetbrains-mono)", fontSize: 12, color: "var(--px-mid)" }}>
              Todavía nadie ha marcado asistencia.
            </div>
          ) : (
            <>
              <div className="px-tabla-head" style={{ "--cols": COL, "--pad": "8px 20px" } as CSSProperties}>
                <span>FECHA</span>
                <span>PERSONA</span>
                <span>ENTRADA</span>
                <span>SALIDA</span>
                <span>TRABAJADO</span>
                <span>ATRASO</span>
                <span>NOTA</span>
              </div>

              {jornadas.map((j, i) => {
                const minutos = minutosTrabajados(j);
                const tarde = (j.late_minutes ?? 0) > 0;
                return (
                  <div
                    key={j.id}
                    className="px-tabla-fila" style={{ "--cols": COL, "--pad": "11px 20px", borderBottom: i < jornadas.length - 1 ? "1px solid var(--px-line2)" : "none" } as CSSProperties}
                  >
                    <span data-l="FECHA" style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 12 }}>{fecha(j.date)}</span>
                    <div data-l="PERSONA" style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{j.staff.name}</div>
                      <div style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: "var(--px-mid)" }}>{j.staff.role.toUpperCase()}</div>
                    </div>
                    <span data-l="ENTRADA" style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 12 }}>{hora(j.checked_in_at)}</span>
                    <span data-l="SALIDA" style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 12, color: j.checked_out_at ? "var(--px-ink)" : "var(--px-ok)" }}>
                      {j.checked_out_at ? hora(j.checked_out_at) : "en turno"}
                    </span>
                    <span data-l="TRABAJADO" style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 12, color: "var(--px-ink2)" }}>
                      {minutos == null ? "—" : formatoDuracion(minutos)}
                    </span>
                    <span data-l="ATRASO" style={{ fontFamily: "var(--font-jetbrains-mono)", fontSize: 11, color: tarde ? "var(--px-alert)" : "var(--px-mid)" }}>
                      {j.late_minutes == null ? "sin turno" : tarde ? `${j.late_minutes} min` : "puntual"}
                    </span>
                    <span data-l="NOTA" style={{ fontSize: 12, color: "var(--px-mid)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {j.note ?? (j.early_leave_minutes ? `Salió ${j.early_leave_minutes} min antes` : "—")}
                    </span>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>
    </>
  );
}
