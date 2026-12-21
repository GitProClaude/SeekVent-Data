# Seekvent : données

Les robots de Seekvent tournent ici, gratuitement, avec GitHub Actions.

- **Robot OpenAgenda** (chaque heure) : soirées OpenAgenda et Shotgun du Grand Lyon → `data/oa.json`
- **Robot Instagram** (toutes les 3 heures) : posts des lieux de `lieux.json`, affiches lues par Gemini → `data/ig.json`, copies d'affiches dans `images/`
- `events.json` : la liste que lit l'appli (événements des 32 prochains jours)
- Erreurs du dernier passage Instagram : `data/ig_erreurs.json`

Secrets à mettre dans Settings > Secrets and variables > Actions : `OPENAGENDA_KEY`, `META_TOKEN`, `GEMINI_KEY`.
Le jeton Meta est à renouveler avant le 15/02/2027.
