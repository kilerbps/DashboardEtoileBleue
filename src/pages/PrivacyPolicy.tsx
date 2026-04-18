import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

const PrivacyPolicy = () => (
  <div className="min-h-screen bg-background text-foreground">
    <div className="max-w-3xl mx-auto px-6 py-12">
      <Link to="/" className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground mb-8 text-sm">
        <ArrowLeft className="w-4 h-4" /> Retour
      </Link>

      <h1 className="text-2xl font-semibold mb-2">Politique de Confidentialité</h1>
      <p className="text-muted-foreground text-sm mb-8">Dernière mise à jour : 29 mars 2026</p>

      <div className="space-y-6 text-sm leading-relaxed text-foreground/90">
        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">1. Responsable du traitement</h2>
          <p>
            La plateforme <strong>Étoile Bleue</strong> est opérée sous l'autorité du Ministère de la Santé Publique,
            Hygiène et Prévoyance Sociale de la République Démocratique du Congo. Elle est destinée à la gestion
            des urgences sanitaires et au déploiement des secours sur le territoire national.
          </p>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">2. Données collectées</h2>
          <p>Dans le cadre de son fonctionnement, la plateforme collecte les données suivantes :</p>
          <ul className="list-disc pl-5 mt-2 space-y-1">
            <li><strong>Numéro de téléphone</strong> — utilisé pour l'authentification et la mise en relation avec les opérateurs d'urgence.</li>
            <li><strong>Localisation GPS</strong> — transmise lors d'un appel d'urgence afin de permettre la géolocalisation et le dispatch des secours.</li>
            <li><strong>Données d'appel</strong> — durée, horodatage et transcriptions éventuelles pour le suivi des interventions.</li>
            <li><strong>Informations de profil</strong> — nom, prénom, rôle, pour les agents et opérateurs enregistrés.</li>
          </ul>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">3. Finalités du traitement</h2>
          <p>Les données sont exclusivement utilisées pour :</p>
          <ul className="list-disc pl-5 mt-2 space-y-1">
            <li>La réception et le traitement des appels d'urgence</li>
            <li>La coordination et le dispatch des unités de secours</li>
            <li>Le suivi statistique des interventions</li>
            <li>L'amélioration continue du service</li>
          </ul>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">4. Conservation des données</h2>
          <p>
            Les données d'appels et d'incidents sont conservées pour une durée conforme aux obligations légales
            en vigueur en RDC. Les données de localisation en temps réel sont supprimées à la fin de chaque session.
          </p>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">5. Partage des données</h2>
          <p>
            Les données ne sont partagées avec aucun tiers commercial. Elles sont accessibles uniquement aux
            opérateurs autorisés, aux superviseurs et aux équipes de secours dans le cadre strict de leurs missions.
          </p>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">6. Sécurité</h2>
          <p>
            Les données sont stockées sur des serveurs sécurisés. Les communications sont chiffrées.
            L'accès aux informations est contrôlé par un système d'authentification et de rôles.
          </p>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">7. Droits des utilisateurs</h2>
          <p>
            Conformément à la réglementation applicable, vous disposez d'un droit d'accès, de rectification
            et de suppression de vos données personnelles. Pour exercer ces droits, contactez l'administration
            du service via les canaux officiels du Ministère de la Santé Publique.
          </p>
        </section>

        <section>
          <h2 className="text-base font-medium mb-2 text-foreground">8. Contact</h2>
          <p>
            Pour toute question relative à la protection des données :<br />
            <strong>Ministère de la Santé Publique, Hygiène et Prévoyance Sociale</strong><br />
            Kinshasa, République Démocratique du Congo
          </p>
        </section>
      </div>
    </div>
  </div>
);

export default PrivacyPolicy;
