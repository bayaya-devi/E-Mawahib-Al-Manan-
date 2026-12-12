# Reprise après incident et sauvegardes

## Périmètre réel

Chaque archive locale vérifiée contient les schémas `public`, `private`, `auth` et `storage`, les données exportées via l'API de gestion Supabase, ainsi que le manifeste Storage. L'archive est chiffrée avec AES-256-CBC + PBKDF2 et protégée contre la modification par une signature HMAC-SHA-256 distincte.

Les archives ne couvrent pas les secrets Vercel/GitHub, les paramètres de projet Supabase ni les clés de signature. Les données Auth restaurables sont couvertes; la configuration Auth et les secrets restent à récupérer depuis le coffre de secrets.

## Politique cible

- Quotidien : 7 versions.
- Hebdomadaire : 4 versions.
- Mensuel : 3 versions environ.
- Avant une migration : exécuter manuellement `daily-encrypted-backup.yml`.
- Stockage : espace privé distinct de DARALQURAN. Les archives sont chiffrées avant transfert; la copie distante est ensuite téléchargée et son HMAC est vérifié dans la même exécution.

GitHub Actions ne conserve jamais le contenu d'une sauvegarde. Il n'exécute et journalise que le résultat. Les clés de chiffrement et d'intégrité doivent être séparées du bucket et disponibles à au moins deux responsables autorisés via un coffre de mots de passe.

## Procédure locale vérifiée

Pour une sauvegarde avant migration, utiliser le répertoire hors dépôt `E:\\DARALQURAN-SecureBackups\\<horodatage>`. Il doit être limité au compte Windows responsable et à `SYSTEM`; aucune archive ni clé ne doit être ajoutée à Git.

1. Créer les exports sous `work` avec les scripts de sauvegarde, sans afficher les secrets.
2. Chiffrer l'archive avec `scripts/create-local-encrypted-backup.ps1 -BackupRoot <dossier> -KeyDirectory E:\\DARALQURAN-SecureBackups\\keys`.
3. Vérifier le chiffrement et le contenu avec `scripts/verify-encrypted-backup-content.ps1`.
4. Restaurer uniquement dans PostgreSQL local isolé avec `scripts/restore-local-production-backup.ps1`; ne jamais fournir l'URL de DARALQURAN à ce script.
5. Contrôler au minimum les profils, classes, écritures financières, comptes Auth, alias et buckets avant toute migration.
6. Révoquer immédiatement le rôle d'export temporaire et nettoyer les fichiers de travail non chiffrés après confirmation de la restauration.

La sauvegarde locale est une protection de livraison ponctuelle: elle ne remplace pas la réplication hors site planifiée décrite ci-dessous.

## Activation unique de la sauvegarde quotidienne

Configurer ces secrets dans l'environnement GitHub `backup-automation`, sans jamais les inscrire dans Git. Cet environnement est volontairement distinct de `production-backup` : il n'autorise que la branche `main` et ne possède que des identifiants de sauvegarde à privilèges minimaux, afin que l'exécution planifiée ne bloque pas les autres protections de déploiement.

Les secrets communs restent `DARALQURAN_BACKUP_DATABASE_URL`, `DARALQURAN_SUPABASE_URL`, `DARALQURAN_SUPABASE_SERVICE_ROLE_KEY`, `BACKUP_ENCRYPTION_KEY` et `BACKUP_INTEGRITY_KEY`.

### Google Drive via rclone (option gratuite prioritaire)

Cette option utilise un dossier Drive privé dédié et le périmètre OAuth `drive.file`, qui limite rclone aux fichiers qu'il crée. Définir les variables d'environnement GitHub `BACKUP_REMOTE_PROVIDER=rclone`, `BACKUP_RCLONE_REMOTE=gdrive` et, facultativement, `BACKUP_RCLONE_PATH=E-Mawahib-Encrypted-Backups`. Ajouter soit `BACKUP_RCLONE_TOKEN` (le JSON produit par `rclone authorize drive` avec le périmètre `drive.file`), soit `BACKUP_RCLONE_CONFIG_B64` (le fichier `rclone.conf` encodé en Base64), avec des permissions de partage limitées aux responsables autorisés.

Le workflow installe rclone, envoie l'archive et son manifeste dans les répertoires `daily`, `weekly` et `monthly`, puis télécharge à nouveau la version quotidienne et vérifie le HMAC. Il applique une rétention de 7/4/3 copies (7 jours, 28 jours, 100 jours) dans ce dossier dédié uniquement. La configuration OAuth est écrite uniquement dans un fichier éphémère avec permissions restrictives sur le runner, puis supprimée; elle n'est jamais écrite dans Git ni dans les journaux d'exécution.

### Stockage S3 compatible (alternative)

Pour S3, définir `BACKUP_REMOTE_PROVIDER=s3` et ajouter `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` et, si nécessaire, `BACKUP_S3_ENDPOINT`.

Le bucket doit être privé, sans endpoint public, et hors de l'infrastructure de production. Exécuter une fois `scripts/configure-backup-s3-lifecycle.sh` avec les mêmes identifiants AWS/S3 pour poser la rétention. Pour un fournisseur S3 compatible qui ne gère pas `put-public-access-block`, définir `BACKUP_S3_ENFORCE_PUBLIC_BLOCK=false` uniquement après avoir vérifié dans sa console que le bucket est privé. Pour les fournisseurs ne proposant pas SSE-S3, définir `BACKUP_S3_SERVER_SIDE_ENCRYPTION=none`: le chiffrement applicatif AES-256 et le HMAC restent obligatoires.

Le workflow est programmé à 03:00 Africa/Casablanca, y compris durant les changements de décalage horaire; il déclenche deux fenêtres UTC possibles et garde seulement celle qui correspond à 03:00 au Maroc. Les échecs remontent dans GitHub Actions et doivent être suivis par les notifications GitHub du responsable du dépôt. Tant que les secrets manquent, le workflow planifié termine en état **non activé**, ne lit aucune donnée de production et n'annonce jamais de sauvegarde réussie.

## Répétition de restauration

La procédure ne cible jamais DARALQURAN. `scripts/restore.sh` refuse le project ref `mdgofogpghlwesaduxrq`, exige `RESTORE_ISOLATED_TARGET=YES`, puis valide la signature et les empreintes avant de lancer `pg_restore`.

Dans GitHub Actions, `isolated-backup-restore.yml` démarre un Supabase local vide, produit une archive chiffrée, vérifie qu'une archive modifiée est rejetée, puis restaure dans une base locale dédiée et contrôle les tables critiques. Cette répétition ne copie aucune donnée personnelle de DARALQURAN.

## Reprise de production

1. Déclarer l'incident et préserver la base affectée pour analyse.
2. Activer la maintenance applicative sans effacer de données.
3. Créer un projet/base de remplacement isolé.
4. Vérifier la signature de l'archive choisie et restaurer la base de remplacement.
5. Réimporter les objets Storage avec contrôle des empreintes du manifeste.
6. Recréer les éléments de configuration non couverts : Auth, secrets et paramètres du projet.
7. Vérifier RLS, `/ready`, puis les parcours direction, professeur et élève.
8. Effectuer le basculement contrôlé des secrets Vercel et surveiller la production trente minutes.

Un test de restauration ou un changement de secrets ne doit jamais cibler la base officielle.
