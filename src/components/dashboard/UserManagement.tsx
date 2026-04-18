import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { UserPlus, Check, Copy, AlertTriangle, Users } from "lucide-react";
import { toast } from "sonner";

const ROLES = [
  { value: "operator", label: "Opérateur" },
  { value: "dispatcher", label: "Régulateur" },
  { value: "supervisor", label: "Superviseur" },
  { value: "admin", label: "Administrateur" },
];

export function UserManagement() {
  const { operator } = useAuth();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("operator");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ password: string; email: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const canManageUsers = operator?.role === "admin" || operator?.role === "superviseur";

  if (!canManageUsers) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-[10px] text-muted-foreground/50">
          Accès réservé aux administrateurs et superviseurs.
        </p>
      </div>
    );
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setResult(null);

    try {
      const { invokeCreateUser } = await import("@/lib/createUserAccount");
      const data = await invokeCreateUser({ email, full_name: fullName, role });

      setResult({ password: data.password || "", email });
      toast.success(`Compte créé pour ${fullName}. Identifiants envoyés par email.`);
      setFullName("");
      setEmail("");
      setRole("operator");
    } catch (err: any) {
      toast.error(err.message || "Erreur inattendue");
    }
    setLoading(false);
  };

  const handleCopy = () => {
    if (result) {
      navigator.clipboard.writeText(result.password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="flex items-center gap-2 px-4 py-3 border-b border-border/30">
        <Users className="w-3.5 h-3.5 text-primary/70" />
        <h2 className="text-[11px] font-semibold text-foreground/90 tracking-[0.1em] uppercase">
          Gestion des utilisateurs
        </h2>
      </div>

      <div className="flex-1 overflow-auto p-4">
        <div className="max-w-md mx-auto">
          <div className="mb-6">
            <h3 className="text-[10px] font-medium text-foreground/80 uppercase tracking-[0.1em] mb-1">
              Créer un nouvel opérateur
            </h3>
            <p className="text-[9px] text-muted-foreground/50 leading-relaxed">
              Un mot de passe temporaire sera généré et envoyé à l'adresse email saisie. L'opérateur devra le changer à sa première connexion.
            </p>
          </div>

          <form onSubmit={handleCreate} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-[9px] text-muted-foreground/50 font-medium uppercase tracking-[0.15em]">
                Nom complet
              </label>
              <input
                type="text"
                value={fullName}
                onChange={e => setFullName(e.target.value)}
                placeholder="Jean-Pierre Kabongo"
                required
                className="w-full px-3 py-2.5 text-[11px] bg-transparent border-b border-border/40 text-foreground placeholder:text-muted-foreground/30 focus:outline-none focus:border-primary/60 transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[9px] text-muted-foreground/50 font-medium uppercase tracking-[0.15em]">
                Identifiant (email)
              </label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="operateur@etoilebleue.cd"
                required
                className="w-full px-3 py-2.5 text-[11px] bg-transparent border-b border-border/40 text-foreground placeholder:text-muted-foreground/30 focus:outline-none focus:border-primary/60 transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[9px] text-muted-foreground/50 font-medium uppercase tracking-[0.15em]">
                Rôle
              </label>
              <select
                value={role}
                onChange={e => setRole(e.target.value)}
                className="w-full px-3 py-2.5 text-[11px] bg-transparent border-b border-border/40 text-foreground focus:outline-none focus:border-primary/60 transition-colors"
              >
                {ROLES.map(r => (
                  <option key={r.value} value={r.value} className="bg-background text-foreground">
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 mt-2 bg-primary/90 text-primary-foreground text-[10px] font-semibold tracking-[0.15em] uppercase hover:bg-primary disabled:opacity-30 disabled:cursor-not-allowed transition-all duration-200 flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <span className="w-3 h-3 border border-primary-foreground/40 border-t-primary-foreground rounded-full animate-spin" />
                  Création...
                </>
              ) : (
                <>
                  <UserPlus className="w-3 h-3" />
                  Créer le compte
                </>
              )}
            </button>
          </form>

          {result && (
            <div className="mt-6 p-4 border border-green-500/20 bg-green-500/5 rounded">
              <div className="flex items-center gap-2 mb-3">
                <Check className="w-3.5 h-3.5 text-green-400" />
                <span className="text-[10px] text-green-400 font-medium uppercase tracking-wide">
                  Compte créé avec succès
                </span>
              </div>
              <div className="space-y-2">
                <div>
                  <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wide">Identifiant</p>
                  <p className="text-[11px] text-foreground/80">{result.email}</p>
                </div>
                <div>
                  <p className="text-[9px] text-muted-foreground/50 uppercase tracking-wide">Mot de passe temporaire</p>
                  <div className="flex items-center gap-2">
                    <code className="text-[11px] text-foreground/80 font-mono">{result.password}</code>
                    <button onClick={handleCopy} className="text-muted-foreground/50 hover:text-primary transition-colors">
                      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
                <p className="text-[9px] text-muted-foreground/40 mt-2">
                  Ces identifiants ont aussi été envoyés par email.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
