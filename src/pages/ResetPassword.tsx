import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Lock, Eye, EyeOff, AlertTriangle, CheckCircle } from "lucide-react";

export default function ResetPassword() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);

  useEffect(() => {
    // Supabase auto-handles the recovery token from the URL hash
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setSessionReady(true);
      }
    });
    // Also check if already in recovery session
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) setSessionReady(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (password.length < 8) {
      setError("Le mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    if (password !== confirm) {
      setError("Les mots de passe ne correspondent pas.");
      return;
    }

    setLoading(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });

    if (updateError) {
      setError(updateError.message);
      setLoading(false);
      return;
    }

    // Set must_change_password to false
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      await supabase.from("users_directory").update({ must_change_password: false } as any).eq("auth_user_id", user.id);
    }

    await supabase.auth.signOut();
    setSuccess(true);
    setLoading(false);
    setTimeout(() => navigate("/login"), 3000);
  };

  if (!sessionReady) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[hsl(0,0%,4%)] dark">
        <div className="text-center">
          <div className="w-5 h-5 border-2 border-primary/30 border-t-primary rounded-full animate-spin mx-auto mb-4" />
          <p className="text-[10px] text-muted-foreground/60 tracking-wide">Vérification du lien...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex items-center justify-center bg-[hsl(0,0%,4%)] dark">
      <div className="fixed top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent" />
      <div className="w-full max-w-[320px] mx-6">
        <div className="mb-10">
          <div className="flex items-center gap-2.5 mb-6">
            <div className="w-8 h-8 border border-primary/40 flex items-center justify-center">
              <Lock className="w-3.5 h-3.5 text-primary/70" />
            </div>
            <div className="h-px flex-1 bg-border/30" />
          </div>
          <h1 className="text-[11px] font-semibold text-foreground/90 tracking-[0.2em] uppercase">
            Nouveau mot de passe
          </h1>
          <p className="text-[9px] text-muted-foreground/60 mt-1 tracking-wide">
            Créez un nouveau mot de passe sécurisé
          </p>
        </div>

        {success ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2 p-3 border-l-2 border-green-500/60 bg-green-500/5">
              <CheckCircle className="w-3 h-3 text-green-400 mt-0.5 flex-shrink-0" />
              <span className="text-[10px] text-green-400 leading-relaxed">
                Mot de passe modifié avec succès. Redirection vers la page de connexion...
              </span>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <div className="flex items-start gap-2 p-3 border-l-2 border-destructive/60 bg-destructive/5">
                <AlertTriangle className="w-3 h-3 text-destructive mt-0.5 flex-shrink-0" />
                <span className="text-[10px] text-destructive/90 leading-relaxed">{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-[9px] text-muted-foreground/50 font-medium uppercase tracking-[0.15em]">
                Nouveau mot de passe
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  autoComplete="new-password"
                  className="w-full px-3 py-2.5 pr-9 text-[11px] bg-transparent border-b border-border/40 text-foreground placeholder:text-muted-foreground/30 focus:outline-none focus:border-primary/60 transition-colors"
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground/30 hover:text-muted-foreground/60 transition-colors">
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[9px] text-muted-foreground/50 font-medium uppercase tracking-[0.15em]">
                Confirmer le mot de passe
              </label>
              <input
                type={showPassword ? "text" : "password"}
                value={confirm}
                onChange={e => setConfirm(e.target.value)}
                placeholder="••••••••"
                required
                autoComplete="new-password"
                className="w-full px-3 py-2.5 text-[11px] bg-transparent border-b border-border/40 text-foreground placeholder:text-muted-foreground/30 focus:outline-none focus:border-primary/60 transition-colors"
              />
            </div>

            <button type="submit" disabled={loading} className="w-full py-2.5 mt-2 bg-primary/90 text-primary-foreground text-[10px] font-semibold tracking-[0.15em] uppercase hover:bg-primary disabled:opacity-30 disabled:cursor-not-allowed transition-all duration-200">
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-3 h-3 border border-primary-foreground/40 border-t-primary-foreground rounded-full animate-spin" />
                  Mise à jour...
                </span>
              ) : "Confirmer le nouveau mot de passe"}
            </button>
          </form>
        )}

        <div className="mt-8 pt-4 border-t border-border/10">
          <p className="text-[8px] text-muted-foreground/30 tracking-wide text-center">
            Accès réservé au personnel autorisé
          </p>
        </div>
      </div>
      <div className="fixed bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-border/20 to-transparent" />
    </div>
  );
}
