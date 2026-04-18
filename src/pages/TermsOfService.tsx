import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

const TermsOfService = () => (
  <div className="min-h-screen bg-background text-foreground">
    <div className="max-w-3xl mx-auto px-6 py-12">
      <Link to="/" className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground mb-8 text-sm">
        <ArrowLeft className="w-4 h-4" /> Retour
      </Link>

      <h1 className="text-2xl font-semibold mb-2">Conditions Générales d'Utilisation</h1>
      <p className="text-muted-foreground text-sm mb-8">Dernière mise à jour : 29 mars 2026</p>

      <div className="space-y-6 text-sm leading-relaxed text-foreground/90">
        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">1. Objet</h2>
          <p>
            Les présentes conditions régissent l'utilisation de la plateforme <strong>Étoile Bleue</strong>,
            système intégré de gestion des urgences sanitaires opéré sous l'autorité du Ministère de la Santé
            Publique, Hygiène et Prévoyance Sociale de la République Démocratique du Congo.
          </p>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">2. Description du service</h2>
          <p>Étoile Bleue permet :</p>
          <ul className="list-disc pl-5 mt-2 space-y-1">
            <li>L'émission d'appels d'urgence depuis l'application mobile</li>
            <li>La géolocalisation des appelants pour le dispatch des secours</li>
            <li>La coordination entre opérateurs, secouristes et structures de santé</li>
            <li>Le suivi en temps réel des interventions</li>
          </ul>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">3. Accès au service</h2>
          <p>
            L'application mobile est accessible à tout citoyen disposant d'un téléphone compatible
            et d'un numéro de téléphone valide en RDC. L'authentification se fait par vérification SMS.
            Le tableau de bord est réservé au personnel autorisé (opérateurs, superviseurs, administrateurs).
          </p>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">4. Obligations de l'utilisateur</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>Utiliser le service exclusivement pour des situations d'urgence réelle</li>
            <li>Fournir des informations exactes lors des appels</li>
            <li>Ne pas effectuer d'appels abusifs ou frauduleux</li>
            <li>Autoriser la géolocalisation lors des appels d'urgence</li>
          </ul>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">5. Responsabilité</h2>
          <p>
            Le service est fourni dans le cadre des moyens disponibles. Le Ministère met en œuvre
            tous les efforts raisonnables pour assurer la disponibilité et la fiabilité du service,
            mais ne saurait garantir une couverture ininterrompue sur l'ensemble du territoire.
          </p>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">6. Protection des données</h2>
          <p>
            L'utilisation des données personnelles est encadrée par notre{" "}
            <Link to="/privacy" className="text-primary hover:underline">
              Politique de Confidentialité
            </Link>.
          </p>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">7. Propriété intellectuelle</h2>
          <p>
            La plateforme Étoile Bleue, son interface, son code et ses contenus sont la propriété
            du Ministère de la Santé Publique de la RDC. Toute reproduction non autorisée est interdite.
          </p>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">8. Droit applicable</h2>
          <p>
            Les présentes conditions sont soumises au droit de la République Démocratique du Congo.
            Tout litige sera porté devant les juridictions compétentes de Kinshasa.
          </p>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">9. Contact</h2>
          <p>
            <strong>Ministère de la Santé Publique, Hygiène et Prévoyance Sociale</strong><br />
            Kinshasa, République Démocratique du Congo
          </p>
        </section>
      </div>
    </div>
  </div>
);

export default TermsOfService;
