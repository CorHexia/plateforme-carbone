# Avec Supabase Cloud plutôt que votre propre Supabase

Français · [English](supabase-cloud.en.md)

Ici, la base de données, Auth et les fichiers sont un projet Supabase Cloud, dans la région **Canada (Central)** de Supabase, et seul le conteneur web (la plateforme et les pages de la console) tourne sur un de vos serveurs. Comparé à [self-hosted.md](self-hosted.md) : démarrage plus rapide et Supabase exploite la base de données, mais un tiers détient les données de l'organisation (au Canada), vous dépendez d'un compte et d'un forfait Supabase, et certains réglages se trouvent dans le tableau de bord de Supabase plutôt que dans des fichiers.

La plateforme n'appelle que son propre projet Supabase ; la Content-Security-Policy envoyée par le conteneur web ne nomme donc que l'adresse de ce projet.

## 1. Le projet Supabase

1. Connectez-vous à [supabase.com/dashboard](https://supabase.com/dashboard) et créez un projet dans l'organisation.
2. Donnez-lui un nom et choisissez un **mot de passe de base de données** (long, aléatoire ; conservez-le dans le coffre de l'organisation : le tableau de bord ne peut pas l'afficher de nouveau).
3. **Région : « Canada (Central) »** (AWS `ca-central-1`, Montréal). Supabase la place sous *Specific regions* dans le sélecteur de région ; vérifiez la liste à jour sur la [page des régions de Supabase](https://supabase.com/docs/guides/platform/regions). **La région ne peut pas être changée une fois le projet créé** : un projet dans la mauvaise région est remplacé par un nouveau projet (et les données sont déplacées), alors vérifiez ce champ avant de cliquer sur Create.
4. Choisissez un forfait. Un projet gratuit se met en pause quand il est inactif et a de faibles limites de stockage et de sauvegardes ; utilisez donc un forfait payant pour une vraie organisation (il ajoute aussi les réglages de session de l'étape 3). Vérifiez les limites de chaque forfait sur la [page des tarifs de Supabase](https://supabase.com/pricing).

Ensuite, dans le projet :

- **Project Settings → API Keys** : notez le **Project URL** (`https://<ref>.supabase.co`) et la **publishable key** (`sb_publishable_…`). La clé publishable est destinée à figurer dans les pages. N'utilisez jamais la clé *secret* dans le conteneur web.
- **Connect** : notez les chaînes de connexion (étape 4).

## 2. Le conteneur web

Sur un petit serveur (1–2 vCPU, 2 Go ; la compilation est le moment le plus lourd ; voir [hosts.md](hosts.md) pour en créer un au Canada) avec Docker et Compose 2.24+ ([README.md](README.md#ce-dont-vous-avez-besoin)), et deux noms DNS qui pointent vers lui (celui de la plateforme et celui de la console ; il n'y a pas de nom d'API : les pages parlent directement à Supabase) :

```sh
sudo install -d -o "$USER" -g "$USER" /opt/carbone && cd /opt/carbone
git clone https://github.com/CorHexia/plateforme-carbone.git && cd plateforme-carbone
cp selfhost/env.web.example selfhost/.env
nano selfhost/.env        # SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, PLATFORM_DOMAIN, CONSOLE_DOMAIN, ACME_EMAIL
docker compose -f selfhost/docker-compose.web.yml up -d --build --wait
```

Les noms, les ports (80 et 443 ouverts) et les certificats fonctionnent comme dans [self-hosted.md](self-hosted.md#1-le-serveur-les-noms-les-ports) ; `WEB_SCHEME=http://` sert pour votre propre proxy.

## 3. Réglages dans le tableau de bord de Supabase

Ce sont les réglages qu'une installation autohébergée fait dans des fichiers. Faites-les avant la première connexion.

**Authentication → URL Configuration**

- Site URL : `https://carbone.example.com`
- Redirect URLs : `https://carbone.example.com/**` et `https://console.example.com/**`

**Authentication → Sign In / Providers**

- **Désactivez** « Allow new users to sign up ». Les comptes viennent des administrateurs de la plateforme.
- Laissez le fournisseur Email activé. Ne touchez pas à « Confirm email » : la plateforme crée ses comptes déjà confirmés.
- Email OTP expiration : **86400** secondes (24 heures) : les courriels indiquent que le lien est valide 24 heures.
- **Désactivez** les connexions anonymes et le fournisseur de téléphone.

**Authentication → Multi-Factor** : gardez TOTP activé (il l'est par défaut). Que la plateforme *demande* ou non le code est un réglage propre à l'organisation, fait à la première exécution.

**Authentication → Emails → SMTP Settings** : activez un serveur SMTP personnalisé et indiquez celui de l'organisation (hôte, port 465 ou 587, utilisateur, mot de passe, adresse et nom de l'expéditeur). L'expéditeur intégré n'atteint que les adresses de l'équipe Supabase et une poignée de courriels par heure ; il ne peut donc pas envoyer d'invitations à de vraies personnes. Ensuite, dans **Authentication → Rate Limits**, augmentez « emails sent » si l'équipe est nombreuse.

**Authentication → Emails → Templates** : pour chaque modèle, collez le fichier tel quel et réglez l'objet. Les fichiers se trouvent dans `supabase/templates/` et les objets dans `supabase/templates/subjects.md` :

| Modèle Supabase | Fichier |
|---|---|
| Reset Password (l'invitation et « mot de passe oublié » utilisent celui-ci) | `recovery.html` |
| Invite user | `invite.html` |
| Confirm sign up | `confirmation.html` |
| Magic Link | `magic_link.html` |
| Change Email Address | `email_change.html` |
| Reauthentication | `reauthentication.html` |

Ne modifiez le texte qu'en éditant `scripts/email-templates.mjs` et en exécutant `node scripts/email-templates.mjs`, puis collez de nouveau : ne modifiez jamais les fichiers générés.

**Authentication → Sessions** (forfait Pro) : « time-box user sessions » = **144 heures**, « inactivity timeout » = **48 heures**, qui sont les valeurs propres à la plateforme (des valeurs plus courtes à cet endroit mettraient fin aux sessions plus tôt ; elles se modifient dans la console, Sécurité). Activez aussi à cet endroit la protection contre les mots de passe compromis.

## 4. La base de données

L'hôte direct `db.<ref>.supabase.co` est uniquement IPv6 sur un forfait sans le complément IPv4. Sur un serveur uniquement IPv4, utilisez la chaîne **Session pooler** de **Connect** (hôte du type `aws-…pooler.supabase.com`, utilisateur `postgres.<ref>`, port 5432). Ensuite, depuis le dossier de la plateforme, sur le serveur ou sur n'importe quel ordinateur muni de `psql` ([README.md](README.md#ce-dont-vous-avez-besoin)) :

```sh
cd /opt/carbone/plateforme-carbone
export PGHOST='<host from Connect>' PGPORT=5432 PGUSER='postgres.<ref>' PGDATABASE=postgres PGSSLMODE=require
read -rs PGPASSWORD && export PGPASSWORD       # saisissez le mot de passe de la base de données ; il n'est ni affiché ni enregistré
./scripts/db-apply.sh
```

Les migrations créent les extensions dont elles ont besoin (`pg_cron`, `pg_net`, `unaccent`) et le compartiment Storage privé. Si l'une d'elles est refusée à cause d'une extension manquante, activez-la sous **Database → Extensions** et relancez le script ; il reprend là où il s'était arrêté.

## 5. Première exécution

Le code d'installation se trouve dans la base de données :

```sh
psql -c "select code from private.setup;"
```

(ou dans l'éditeur SQL du tableau de bord). Ouvrez ensuite `https://console.example.com` et suivez [../first-run.md](../first-run.md) (en anglais) : l'écran d'installation de la console, son application d'authentification, le premier administrateur de la plateforme.

## 6. Mises à jour, sauvegardes, vérifications

- **Mise à jour** : `git pull --ff-only`, appliquez **d'abord** les migrations (étape 4), puis reconstruisez le conteneur web : `docker compose -f selfhost/docker-compose.web.yml up -d --build --wait`. (`scripts/update.sh` sert à l'installation autohébergée ; il ne pilote pas Supabase Cloud.)
- **Sauvegardes** : les sauvegardes de Supabase dépendent du forfait (sauvegardes quotidiennes sur les forfaits payants, restauration à un instant précis, ou point-in-time recovery, en complément) : voir **Database → Backups** dans le tableau de bord. Elles n'incluent **pas** les fichiers de Storage, qui sont conservés à part. Gardez votre propre copie des deux, hors de Supabase : la base de données avec `pg_dump --format=custom` par le session pooler (un `pg_dump` au moins aussi récent que le PostgreSQL du projet), et les fichiers par le point d'accès compatible S3 de Storage (**Project Settings → Storage**) avec n'importe quel outil S3. Testez une restauration sur un projet jetable.
- **Les vérifications SQL** : `./scripts/test-stack.sh` les exécute sur une base de données locale jetable, quelle que soit celle que vous utilisez en production ([operations.md](operations.md#exécuter-les-vérifications-sql)). Ne les exécutez jamais sur le projet réel.
- **Synchronisation Outlook** (facultatif) : les fonctions sont déployées dans le projet avec la CLI de Supabase, comme l'explique [../outlook-sync.md](../outlook-sync.md) (en anglais).
