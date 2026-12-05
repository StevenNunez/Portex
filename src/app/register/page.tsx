"use client";

import { useState } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { pedirCodigoDeRegistro, confirmarRegistro, reenviarCodigoDeRegistro } from "@/app/registro-actions";
import MarcaPortex from "@/components/MarcaPortex";
import { mensajeParaPersona } from "@/lib/errores";

const INPUT_STYLE: CSSProperties = {
  width: "100%",
  padding: "10px 14px",
  fontSize: 14,
  fontFamily: "var(--font-inter-tight), Inter, system-ui, sans-serif",
  border: "1px solid var(--px-line)",
  borderRadius: 8,
  outline: "none",
  background: "white",
  color: "var(--px-ink)",
  letterSpacing: "-0.005em",
};

export default function RegisterPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Paso 2: ya se mandó el código y la persona tiene que escribirlo.
  const [esperandoCodigo, setEsperandoCodigo] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError("La contraseña debe tener al menos 8 caracteres.");
      return;
    }

    setLoading(true);
    try {
      const res = await pedirCodigoDeRegistro({ nombre: name, email });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setEsperandoCodigo(true);
    } catch (err) {
      setError(mensajeParaPersona(err, "registro"));
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAviso(null);
    setLoading(true);
    try {
      const res = await confirmarRegistro({ email, codigo, password });
      if (!res.ok) {
        setError(res.error);
        setLoading(false);
        return;
      }
      router.push("/onboarding");
      router.refresh();
    } catch (err) {
      setError(mensajeParaPersona(err, "registro"));
      setLoading(false);
    }
  }

  async function handleReenviar() {
    setError(null);
    setAviso(null);
    try {
      const res = await reenviarCodigoDeRegistro({ email });
      if (!res.ok) setError(res.error);
      else setAviso("Te mandamos un código nuevo. El anterior ya no sirve.");
    } catch (err) {
      setError(mensajeParaPersona(err, "registro"));
    }
  }

  if (esperandoCodigo) {
    const completo = codigo.replace(/\D/g, "").length >= 6;
    return (
      <div
        style={{
          minHeight: "100dvh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--px-bone)",
          padding: "40px 20px",
        }}
      >
        <MarcaPortex href="/" />
        <div
          style={{
            width: "100%",
            maxWidth: 400,
            background: "white",
            border: "1px solid var(--px-line)",
            borderRadius: 16,
            padding: "36px 32px",
          }}
        >
          <h1 style={{ margin: "0 0 8px", fontSize: 22, fontWeight: 700, letterSpacing: "-0.03em", color: "var(--px-ink)" }}>
            Revisa tu correo
          </h1>
          <p style={{ margin: "0 0 24px", fontSize: 14, color: "var(--px-mid)", lineHeight: 1.6 }}>
            Te mandamos un código a <strong style={{ color: "var(--px-ink)" }}>{email}</strong>.
            Escríbelo acá para activar tu cuenta. Si no lo ves, revisa la carpeta de spam.
          </p>

          {error && (
            <div role="alert" style={{ background: "oklch(0.96 0.05 28)", border: "1px solid oklch(0.88 0.12 28)", borderRadius: 8, padding: "10px 14px", marginBottom: 16, fontSize: 13, color: "oklch(0.40 0.18 28)" }}>
              {error}
            </div>
          )}
          {aviso && (
            <div role="status" style={{ background: "oklch(0.96 0.04 145)", border: "1px solid oklch(0.85 0.08 145)", borderRadius: 8, padding: "10px 14px", marginBottom: 16, fontSize: 13, color: "oklch(0.38 0.12 145)" }}>
              {aviso}
            </div>
          )}

          <form onSubmit={handleConfirmar}>
            <label style={{ display: "block", marginBottom: 20 }}>
              <span style={{ display: "block", fontSize: 13, fontWeight: 500, marginBottom: 6, color: "var(--px-ink2)" }}>
                Código
              </span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                maxLength={10}
                value={codigo}
                onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))}
                placeholder="12345678"
                style={{ ...INPUT_STYLE, fontFamily: "var(--font-jetbrains-mono), monospace", fontSize: 22, letterSpacing: "0.2em", textAlign: "center", padding: "12px 14px" }}
              />
            </label>
            <button
              type="submit"
              disabled={loading || !completo}
              style={{
                width: "100%",
                padding: "11px",
                background: loading || !completo ? "var(--px-line)" : "var(--px-ink)",
                color: "var(--px-bone)",
                border: "none",
                borderRadius: 8,
                fontSize: 14,
                fontWeight: 600,
                fontFamily: "var(--font-inter-tight), Inter, system-ui, sans-serif",
                letterSpacing: "-0.02em",
                cursor: loading || !completo ? "not-allowed" : "pointer",
              }}
            >
              {loading ? "Activando…" : "Activar mi cuenta"}
            </button>
          </form>

          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 18, fontSize: 13 }}>
            <button type="button" onClick={handleReenviar} style={{ background: "none", border: "none", padding: 0, color: "var(--px-ink2)", textDecoration: "underline", cursor: "pointer", font: "inherit" }}>
              Mandar otro código
            </button>
            <button
              type="button"
              onClick={() => { setEsperandoCodigo(false); setCodigo(""); setError(null); setAviso(null); }}
              style={{ background: "none", border: "none", padding: 0, color: "var(--px-mid)", cursor: "pointer", font: "inherit" }}
            >
              Cambiar correo
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        background: "var(--px-bone)",
        padding: "40px 20px",
      }}
    >
      {/* Logo */}
      <MarcaPortex href="/" />

      {/* Card */}
      <div
        style={{
          width: "100%",
          maxWidth: 400,
          background: "white",
          border: "1px solid var(--px-line)",
          borderRadius: 16,
          padding: "36px 32px",
        }}
      >
        <h1
          style={{
            margin: "0 0 6px",
            fontSize: 22,
            fontWeight: 700,
            letterSpacing: "-0.03em",
            color: "var(--px-ink)",
          }}
        >
          Crea tu cuenta
        </h1>
        <p style={{ margin: "0 0 28px", fontSize: 14, color: "var(--px-mid)", lineHeight: 1.5 }}>
          Administra el acceso de tu condominio desde el día uno.
        </p>

        {error && (
          <div
            style={{
              background: "oklch(0.96 0.05 28)",
              border: "1px solid oklch(0.88 0.12 28)",
              borderRadius: 8,
              padding: "10px 14px",
              marginBottom: 20,
              fontSize: 13,
              color: "oklch(0.40 0.18 28)",
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 16 }}>
            <label
              style={{
                display: "block",
                fontSize: 13,
                fontWeight: 500,
                marginBottom: 6,
                color: "var(--px-ink2)",
              }}
            >
              Nombre completo
            </label>
            <input aria-label="Nombre completo"
              type="text"
              required
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="María González"
              style={INPUT_STYLE}
            />
          </div>

          <div style={{ marginBottom: 16 }}>
            <label
              style={{
                display: "block",
                fontSize: 13,
                fontWeight: 500,
                marginBottom: 6,
                color: "var(--px-ink2)",
              }}
            >
              Email
            </label>
            <input aria-label="Email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="correo@ejemplo.com"
              style={INPUT_STYLE}
            />
          </div>

          <div style={{ marginBottom: 28 }}>
            <label
              style={{
                display: "block",
                fontSize: 13,
                fontWeight: 500,
                marginBottom: 6,
                color: "var(--px-ink2)",
              }}
            >
              Contraseña
            </label>
            <input aria-label="Contraseña"
              type="password"
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 8 caracteres"
              style={INPUT_STYLE}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            style={{
              width: "100%",
              padding: "11px",
              background: loading ? "var(--px-line)" : "var(--px-ink)",
              color: "var(--px-bone)",
              border: "none",
              borderRadius: 8,
              fontSize: 14,
              fontWeight: 600,
              fontFamily: "var(--font-inter-tight), Inter, system-ui, sans-serif",
              letterSpacing: "-0.02em",
              cursor: loading ? "not-allowed" : "pointer",
            }}
          >
            {loading ? "Enviando código…" : "Crear cuenta"}
          </button>
        </form>

        <p
          style={{
            marginTop: 20,
            fontSize: 12,
            color: "var(--px-mid)",
            textAlign: "center",
            lineHeight: 1.5,
          }}
        >
          Al crear tu cuenta, aceptas nuestros{" "}
          {/* En pestaña nueva: leer los términos no debería costarle el formulario
              a medio llenar. */}
          <a
            href="/terminos"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "var(--px-mid)", textDecoration: "underline" }}
          >
            Términos
          </a>{" "}
          y{" "}
          <a
            href="/privacidad"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "var(--px-mid)", textDecoration: "underline" }}
          >
            Política de Privacidad
          </a>
          .
        </p>
      </div>

      <p style={{ marginTop: 24, fontSize: 14, color: "var(--px-mid)" }}>
        ¿Ya tienes cuenta?{" "}
        <Link
          href="/login"
          style={{ color: "var(--px-ink)", fontWeight: 500, textDecoration: "none" }}
        >
          Inicia sesión
        </Link>
      </p>
    </div>
  );
}
