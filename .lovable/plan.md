
Le dossier `electron-release/` doit être supprimé. Je vérifie son existence puis je le supprime en mode default.

## Plan

1. Supprimer récursivement le dossier `electron-release/` à la racine du projet via `rm -rf electron-release/`
2. Confirmer la suppression avec un `ls` sur la racine

C'est une opération simple, une seule étape destructive. Aucun impact sur le fonctionnement du projet (ce dossier ne contient que les binaires Electron packagés, pas de code source utilisé par l'app web).

**Rappel** : comme expliqué précédemment, supprimer le dossier ne purge **pas** l'historique Git de GitHub. Pour résoudre l'erreur >100 Mo sur GitHub il faudra toujours soit reconnecter le repo (Connectors → GitHub → Disconnect/Reconnect), soit utiliser `git filter-repo` en local.
