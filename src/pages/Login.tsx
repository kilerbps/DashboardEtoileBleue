/**
 * Login — Écran de connexion opérateur PABX Étoile Bleue
 * Interface Carbon Design avec authentification Lovable Cloud.
 * Forcé en mode dark.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Eye, EyeOff, AlertTriangle, Lock, ArrowLeft, CheckCircle } from "lucide-react";

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<"login" | "forgot">("login");
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotSent, setForgotSent] = useState(false);
  const [forgotLoading, setForgotLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    const ok = await login(email, password);
    if (!ok) setError("Identifiants incorrects. Veuillez réessayer.");
    setLoading(false);
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setForgotLoading(true);

    try {
      await supabase.functions.invoke("send-reset-password", {
        body: { email: forgotEmail },
      });
      setForgotSent(true);
    } catch {
      // Always show success to not reveal if user exists
      setForgotSent(true);
    }
    setForgotLoading(false);
  };

  return (
    <div className="h-screen w-screen flex items-center justify-center bg-[hsl(0,0%,4%)] dark">
      <div className="fixed top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent" />

      <div className="w-full max-w-[320px] mx-6">
        {/* Header */}
        <div className="mb-10">
          <div className="flex items-center gap-2.5 mb-6">
            <div className="w-8 h-8 border border-primary/40 flex items-center justify-center">
              <Lock className="w-3.5 h-3.5 text-primary/70" />
            </div>
            <div className="h-px flex-1 bg-border/30" />
          </div>
          <h1 className="text-[11px] font-semibold text-foreground/90 tracking-[0.2em] uppercase">
            PABX Étoile Bleue
          </h1>
          <p className="text-[9px] text-muted-foreground/60 mt-1 tracking-wide leading-relaxed">
            Ministère de la Santé Publique · RDC
          </p>
        </div>

        {mode === "login" ? (
          <form onSubmit={handleLogin} className="space-y-5">
            {error && (
              <div className="flex items-start gap-2 p-3 border-l-2 border-destructive/60 bg-destructive/5">
                <AlertTriangle className="w-3 h-3 text-destructive mt-0.5 flex-shrink-0" />
                <span className="text-[10px] text-destructive/90 leading-relaxed">{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-[9px] text-muted-foreground/50 font-medium uppercase tracking-[0.15em]">
                Identifiant
              </label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="operateur@etoilebleue.cd"
                required
                autoComplete="email"
                className="w-full px-3 py-2.5 text-[11px] bg-transparent border-b border-border/40 text-foreground placeholder:text-muted-foreground/30 focus:outline-none focus:border-primary/60 transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[9px] text-muted-foreground/50 font-medium uppercase tracking-[0.15em]">
                Mot de passe
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  autoComplete="current-password"
                  className="w-full px-3 py-2.5 pr-9 text-[11px] bg-transparent border-b border-border/40 text-foreground placeholder:text-muted-foreground/30 focus:outline-none focus:border-primary/60 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground/30 hover:text-muted-foreground/60 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 mt-2 bg-primary/90 text-primary-foreground text-[10px] font-semibold tracking-[0.15em] uppercase hover:bg-primary disabled:opacity-30 disabled:cursor-not-allowed transition-all duration-200"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-3 h-3 border border-primary-foreground/40 border-t-primary-foreground rounded-full animate-spin" />
                  Connexion...
                </span>
              ) : "Se connecter"}
            </button>

            <div className="text-center">
              <button
                type="button"
                onClick={() => { setMode("forgot"); setError(""); }}
                className="text-[9px] text-primary/60 hover:text-primary transition-colors tracking-wide"
              >
                Mot de passe oublié ?
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-5">
            {forgotSent ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2 p-3 border-l-2 border-green-500/60 bg-green-500/5">
                  <CheckCircle className="w-3 h-3 text-green-400 mt-0.5 flex-shrink-0" />
                  <span className="text-[10px] text-green-400 leading-relaxed">
                    Si un compte est associé à cette adresse, un email de réinitialisation a été envoyé. Vérifiez votre boîte de réception.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => { setMode("login"); setForgotSent(false); setForgotEmail(""); }}
                  className="flex items-center gap-1.5 text-[9px] text-primary/60 hover:text-primary transition-colors tracking-wide"
                >
                  <ArrowLeft className="w-3 h-3" />
                  Retour à la connexion
                </button>
              </div>
            ) : (
              <form onSubmit={handleForgotPassword} className="space-y-5">
                <p className="text-[10px] text-muted-foreground/60 leading-relaxed">
                  Saisissez votre identifiant pour recevoir un lien de réinitialisation par email.
                </p>

                <div className="space-y-1.5">
                  <label className="block text-[9px] text-muted-foreground/50 font-medium uppercase tracking-[0.15em]">
                    Identifiant (email)
                  </label>
                  <input
                    type="email"
                    value={forgotEmail}
                    onChange={e => setForgotEmail(e.target.value)}
                    placeholder="operateur@etoilebleue.cd"
                    required
                    autoComplete="email"
                    className="w-full px-3 py-2.5 text-[11px] bg-transparent border-b border-border/40 text-foreground placeholder:text-muted-foreground/30 focus:outline-none focus:border-primary/60 transition-colors"
                  />
                </div>

                <button
                  type="submit"
                  disabled={forgotLoading}
                  className="w-full py-2.5 mt-2 bg-primary/90 text-primary-foreground text-[10px] font-semibold tracking-[0.15em] uppercase hover:bg-primary disabled:opacity-30 disabled:cursor-not-allowed transition-all duration-200"
                >
                  {forgotLoading ? (
                    <span className="flex items-center justify-center gap-2">
                      <span className="w-3 h-3 border border-primary-foreground/40 border-t-primary-foreground rounded-full animate-spin" />
                      Envoi...
                    </span>
                  ) : "Envoyer le lien"}
                </button>

                <button
                  type="button"
                  onClick={() => { setMode("login"); setError(""); }}
                  className="flex items-center gap-1.5 text-[9px] text-primary/60 hover:text-primary transition-colors tracking-wide"
                >
                  <ArrowLeft className="w-3 h-3" />
                  Retour à la connexion
                </button>
              </form>
            )}
          </div>
        )}

        <div className="mt-8 pt-4 border-t border-border/10 space-y-2">
          <p className="text-[8px] text-muted-foreground/30 tracking-wide text-center">
            Accès réservé au personnel autorisé
          </p>
          <div className="flex justify-center gap-3 text-[9px]">
            <Link to="/privacy" className="text-muted-foreground/40 hover:text-muted-foreground transition-colors">
              Politique de confidentialité
            </Link>
            <span className="text-muted-foreground/20">·</span>
            <Link to="/terms" className="text-muted-foreground/40 hover:text-muted-foreground transition-colors">
              Conditions d'utilisation
            </Link>
          </div>
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-border/20 to-transparent" />
    </div>
  );
}
