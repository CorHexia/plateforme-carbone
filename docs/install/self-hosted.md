# Installer sur un serveur Linux, pas à pas

Français · [English](self-hosted.en.md)

Lisez d'abord [README.md](README.md) (ce dont vous avez besoin). Les commandes sont pour Ubuntu Server 24.04 LTS; Debian 12 est identique. `example.com` représente le domaine de l'organisation : remplacez-le partout. Quand une commande contient `$USER`, il s'agit du compte avec lequel vous ouvrez votre session SSH (pas root).

Le résultat de ces étapes a été vérifié de bout en bout sur un environnement jetable : chaque migration appliquée, les vérifications SQL réussies, la première exécution faite dans un navigateur (code d'installation, compte de la console, application d'authentification, premier administrateur, connexion à la plateforme, courriel d'invitation, un PDF envoyé puis affiché), une sauvegarde restaurée sur une installation vidée. Le HTTPS avec un certificat public n'a pas pu être essayé de cette façon (Let's Encrypt exige un vrai domaine); tout le reste autour l'a été.

## 1. Le serveur, les noms, les ports

1. Créez le serveur ([hosts.md](hosts.md)) et notez son adresse IP publique.
2. Dans le DNS du domaine, créez trois enregistrements qui pointent vers cette adresse (type A, plus AAAA si le serveur a une adresse IPv6) :

   ```
   carbone.example.com   A   203.0.113.10
   console.example.com   A   203.0.113.10
   api.example.com       A   203.0.113.10
   ```

   Attendez qu'ils répondent (`dig +short carbone.example.com`) **avant** de démarrer la plateforme : Caddy demande les certificats à Let's Encrypt à son premier démarrage, et un nom qui ne se résout pas encore l'oblige à réessayer lentement.
3. Laissez entrer depuis Internet les ports 22 (SSH), 80 et 443 (TCP), et 443 (UDP, facultatif, HTTP/3), et rien d'autre. Sur le serveur, si vous utilisez `ufw` :

   ```sh
   sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp && sudo ufw enable
   ```

   Docker publie les ports des conteneurs en contournant `ufw`; les fichiers de la plateforme lient donc tout, sauf 80 et 443, à `127.0.0.1` : c'est le pare-feu du fournisseur infonuagique (groupe de sécurité) sur lequel il faut compter, `ufw` servant de seconde ligne.

## 2. Outils, Docker et dossier de projet de Supabase

Toute la plateforme se trouve dans un seul dossier, `/opt/carbone` :

```sh
sudo apt-get update && sudo apt-get install -y git curl postgresql-client
sudo install -d -o "$USER" -g "$USER" /opt/carbone
cd /opt/carbone
git clone https://github.com/CorHexia/plateforme-carbone.git
```

Supabase publie un script qui installe Docker et prépare son dossier d'auto-hébergement, avec des mots de passe et des clés neufs. Utilisez la version avec laquelle la plateforme a été vérifiée (`self-hosted/v0.8.6`) :

```sh
curl -fsSL https://raw.githubusercontent.com/supabase/supabase/self-hosted/v0.8.6/docker/setup.sh -o supabase-setup.sh
less supabase-setup.sh          # lisez-le avant de l'exécuter
sh supabase-setup.sh --ref self-hosted/v0.8.6 --project-dir supabase
```

Il installe Docker Engine et le plugiciel Compose s'ils sont absents (ajoutez `--skip-deps` si vous les avez installés vous-même), copie le dossier `docker/` de Supabase vers `/opt/carbone/supabase`, génère les secrets et les clés, puis pose quatre questions. Répondez :

| Question | Réponse |
|---|---|
| `SUPABASE_PUBLIC_URL` | `https://api.example.com` |
| `API_EXTERNAL_URL` | `https://api.example.com/auth/v1` |
| `SITE_URL` | `https://carbone.example.com` |
| `PROXY_DOMAIN` | `api.example.com` (non utilisé par la plateforme) |

S'il vous a ajouté au groupe `docker`, fermez votre session puis rouvrez-la. Ensuite :

```sh
cd /opt/carbone/supabase
rm -f .env.old docker-compose.yml.old    # restes de l'installation; .env.old contient des secrets
chmod 600 .env
docker compose version                   # 2.24 ou plus récent
```

`/opt/carbone/supabase/.env` contient maintenant le mot de passe de la base de données, les clés secrètes et la clé publiable (`SUPABASE_PUBLISHABLE_KEY`, `sb_publishable_…`, celle qui est destinée à figurer dans les pages). **Copiez `.env` dans un endroit sûr dès maintenant** (un gestionnaire de mots de passe ou le coffre-fort de l'organisation) : sans lui, une sauvegarde ne peut pas être restaurée sur un nouveau serveur.

## 3. Paramètres

### Le `.env` de Supabase

Ouvrez `/opt/carbone/supabase/.env` et réglez ces valeurs (les lignes existent déjà; modifiez-les, n'ajoutez pas une seconde copie) :

```sh
# Qui peut s'inscrire : personne. Les comptes sont créés par les administrateurs de la plateforme.
DISABLE_SIGNUP=true
ENABLE_EMAIL_AUTOCONFIRM=false
ENABLE_PHONE_SIGNUP=false
ENABLE_ANONYMOUS_USERS=false

# Où Auth renvoie les gens : la plateforme (SITE_URL ci-dessus) et la console.
ADDITIONAL_REDIRECT_URLS=https://console.example.com/**

# L'API n'expose que le schéma `public`. Le schéma `privileged` doit rester hors de portée.
PGRST_DB_SCHEMAS=public

# Courriel, par le serveur SMTP de l'organisation (port 465 : TLS dès le départ; 587 : STARTTLS).
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=carbone@example.com
SMTP_PASS=the-smtp-password
SMTP_ADMIN_EMAIL=carbone@example.com
SMTP_SENDER_NAME=Plateforme Carbone
```

Laissez `ENABLE_EMAIL_SIGNUP=true` : cela garde active la connexion par courriel et mot de passe (les inscriptions sont refusées par `DISABLE_SIGNUP`). L'application d'authentification (TOTP) est activée par défaut. Sans serveur SMTP, laissez les lignes `SMTP_*` telles quelles : les invitations échoueront, et les administrateurs remettront plutôt des mots de passe temporaires.

### Les paramètres de la plateforme

Le compose de Supabase lit une liste de fichiers dans `COMPOSE_FILE`. La plateforme en ajoute deux : le conteneur web et ce dont Auth a besoin (modèles de courriel, deuxième facteur). Remplacez la ligne `COMPOSE_FILE` de Supabase et ajoutez à la suite les paramètres de la plateforme :

```sh
cd /opt/carbone/supabase
sed -i '/^COMPOSE_FILE=/d' .env
cat /opt/carbone/plateforme-carbone/selfhost/env.example >> .env
nano .env
```

À la fin du fichier, réglez `PLATFORM_DOMAIN`, `CONSOLE_DOMAIN`, `API_DOMAIN` (les trois noms) et `ACME_EMAIL` (une vraie adresse de l'organisation). Laissez `WEB_SCHEME` vide. Chaque ligne de `selfhost/env.example` dit ce qu'elle fait. Vérifiez que Compose lit tout sans se plaindre :

```sh
docker compose config --quiet && echo ok
```

Ce que fait la surcharge (`selfhost/docker-compose.carbone.yml`, commenté ligne par ligne) : ajoute le conteneur web; laisse de côté Realtime, les Edge Functions, le pooler et le tableau de bord; garde la base de données (127.0.0.1:5432) et la passerelle de Supabase (127.0.0.1:8000) hors du réseau; active l'application d'authentification dans Auth; donne à Auth les modèles de courriel (le conteneur web les lui sert sur le réseau propre à Docker) et leurs objets; fixe la durée de vie du lien dans le courriel à 24 heures.

## 4. Démarrer

```sh
cd /opt/carbone/supabase
docker compose up -d --build --wait
docker compose ps
```

Le premier démarrage télécharge environ 5 Go d'images, construit l'image web (quelques minutes : elle compile la plateforme et la console) et démarre sept conteneurs. Chacun doit être `healthy`. Caddy obtient alors les trois certificats :

```sh
docker compose logs web | grep -i "certificate obtained"
curl -sI https://carbone.example.com | head -5
```

Si un certificat n'est pas obtenu, consultez [Dépannage](operations.md#dépannage).

## 5. La base de données

Les tables, les règles et les fonctions de la plateforme proviennent des migrations dans `supabase/migrations`. Appliquez-les depuis le dossier de la plateforme, la connexion étant lue dans le `.env` de Supabase :

```sh
cd /opt/carbone/plateforme-carbone
export SUPABASE_DIR=/opt/carbone/supabase
. scripts/db-env.sh
./scripts/db-apply.sh
```

Environ 60 migrations s'appliquent en quelques secondes; le script affiche `migrations up to date` à la fin, et peut être relancé sans dommage (il saute ce que la base a déjà vu, consigné dans `supabase_migrations.schema_migrations`). Il utilise `psql`, une migration par transaction. N'utilisez **pas** `supabase db push` : la CLI de Supabase échoue sur les migrations dont le corps est `begin atomic … end`, que `psql` exécute sans problème.

Les migrations créent aussi le compartiment Storage privé, les extensions que la plateforme utilise (`pg_cron`, `pg_net`, `unaccent`, `pgcrypto`, toutes dans l'image de Supabase) et les tâches planifiées suivantes, qui ne demandent rien de votre part : l'expiration des mots de passe temporaires, l'élagage du journal de la synchronisation et, seulement quand la synchronisation Outlook est activée, ses deux réveils.

## 6. Première exécution

Lisez dans la base de données le code d'installation à usage unique :

```sh
. scripts/db-env.sh      # si c'est un nouveau terminal
psql -c "select code from private.setup;"
```

Ouvrez `https://console.example.com`. Tant que rien n'est configuré, la console affiche l'écran d'installation : le code, le premier compte de la console (courriel, nom, mot de passe d'au moins 12 caractères), le nom et le pays de l'organisation, un logo (facultatif) et l'interrupteur du deuxième facteur (activé par défaut, recommandé). La console demande ensuite de configurer sa propre application d'authentification, puis d'ajouter le **premier administrateur de la plateforme**, qui reçoit un courriel d'invitation ou un mot de passe temporaire à lui transmettre. Cet administrateur se connecte ensuite à `https://carbone.example.com`. Les détails, les règles, et ce qu'il faut faire en cas de code perdu ou de mot de passe de la console perdu : [../first-run.md](../first-run.md) (en anglais).

Tant que l'installation n'est pas terminée, la page de connexion de la plateforme indique qu'elle n'est pas encore configurée et affiche un bouton pour ouvrir la console.

## 7. Vérifier

- `https://carbone.example.com` affiche la page de connexion, avec le nom et le logo de l'organisation une fois l'installation terminée.
- Un courriel d'invitation arrive, en français ou en anglais selon la langue de la personne, avec l'apparence de la plateforme.
- Seuls les ports prévus sont à l'écoute : `sudo ss -ltnp | grep -v 127.0.0.1` montre Caddy sur 80 et 443, SSH sur 22, et rien d'autre.
- Les en-têtes de sécurité sont présents : `curl -sI https://carbone.example.com | grep -i -E "content-security-policy|strict-transport|x-frame"`. La politique ne nomme que `'self'` et `https://api.example.com`.
- L'API ne répond qu'à ce que l'application utilise : `curl -s https://api.example.com/` répond `Not found`; `…/auth/v1/health` répond 401 sans la clé.
- L'inscription est fermée : `curl -s -X POST https://api.example.com/auth/v1/signup -H "apikey: <the publishable key>" -H 'content-type: application/json' -d '{"email":"a@b.co","password":"x12345678901"}'` est refusée.
- Une première sauvegarde fonctionne : [operations.md](operations.md#sauvegardes).

## Options

### Le tableau de bord (Studio)

Désactivé par défaut, car la plateforme n'en a jamais besoin. Pour consulter la base de données dans le tableau de bord de Supabase, démarrez-le pour un moment et accédez-y par un tunnel SSH (il est lié à `127.0.0.1` et n'est pas servi par le conteneur web) :

```sh
cd /opt/carbone/supabase && docker compose --profile admin up -d studio meta
# sur votre ordinateur :
ssh -L 8000:127.0.0.1:8000 you@api.example.com      # puis ouvrez http://localhost:8000
```

Il demande les `DASHBOARD_USERNAME` et `DASHBOARD_PASSWORD` du `.env`. Arrêtez-le ensuite : `docker compose --profile admin stop studio meta`. Le port 8000 est le `API_GW_HTTP_PORT` de Supabase; si un autre programme du serveur l'occupe, modifiez cette ligne du `.env`.

### La synchronisation du calendrier Outlook

Désactivée par défaut; quand elle est désactivée, la plateforme n'effectue aucun appel à Microsoft. Pour l'offrir : enregistrez une application dans le locataire Microsoft Entra de l'organisation, dont [../outlook-sync.md](../outlook-sync.md) (en anglais) liste les besoins, puis ajoutez au `.env` les cinq valeurs `OUTLOOK_…` (commentées à la fin de `env.example`), ajoutez `/opt/carbone/plateforme-carbone/selfhost/docker-compose.outlook.yml` à `COMPOSE_FILE` après le fichier de la plateforme, et exécutez `docker compose up -d`. Cela démarre le service Edge Functions de Supabase avec les deux fonctions de la plateforme. Conservez `OUTLOOK_TOKEN_KEY` en lieu sûr : une nouvelle clé dissocie tout le monde.

### Derrière votre propre proxy

Si le proxy ou l'équilibreur de charge de l'organisation détient les certificats, faites en sorte que le conteneur web parle en HTTP simple : dans le `.env`, réglez `WEB_SCHEME=http://` et `WEB_HTTP_PORT=8080` (et laissez le port 443 inutilisé); votre proxy transmet les trois noms à ce port, en conservant l'en-tête `Host`. Réglez `ADDITIONAL_REDIRECT_URLS`, `SITE_URL` et les autres sur les adresses `https://`, comme auparavant : les pages sont construites avec elles. Derrière un proxy, les en-têtes de sécurité proviennent toujours du conteneur web.

### Une autre version de Supabase

La plateforme est vérifiée avec la version indiquée plus haut. Pour passer à une version plus récente, utilisez le `update.sh` de Supabase dans `/opt/carbone/supabase` (il fusionne les nouveaux fichiers compose et conserve votre `.env`; il ne sauvegarde pas les données : exécutez d'abord le `scripts/backup.sh` de la plateforme), puis vérifiez `docker compose config --quiet` et exécutez les vérifications SQL ([operations.md](operations.md#exécuter-les-vérifications-sql)) sur un environnement jetable de la même version avant de le faire sur celui de production.

## Sur votre propre ordinateur

Pour essayer la plateforme, sans domaine ni certificat, sur un Mac ou un Linux avec Docker. Les noms qui se terminent par `.localhost` pointent déjà vers votre propre ordinateur dans Chrome et Firefox. Suivez les étapes 2 à 6, avec ces différences :

- Passez l'étape 1. Répondez aux questions de Supabase avec `http://api.localhost:8080`, `http://api.localhost:8080/auth/v1` et `http://carbone.localhost:8080`; exécutez le script avec `--skip-deps` si Docker est déjà installé.
- Dans `.env` : `ADDITIONAL_REDIRECT_URLS=http://console.localhost:8080/**`, et à la fin, à partir de `env.example`, `PLATFORM_DOMAIN=carbone.localhost`, `CONSOLE_DOMAIN=console.localhost`, `API_DOMAIN=api.localhost`, `ACME_EMAIL=test@example.com`, `WEB_SCHEME=http://`, `WEB_HTTP_PORT=8080`.
- Sur un **Mac avec Docker Desktop**, ajoutez `/opt/carbone/plateforme-carbone/selfhost/docker-compose.macos.yml` (avec vos propres dossiers) à la fin de `COMPOSE_FILE` : sans lui, l'envoi de fichiers échoue (les dossiers partagés de Docker Desktop ne conservent pas les attributs étendus, dont Storage a besoin).
- Il n'y a pas de serveur de courriel : dans la console, donnez un mot de passe temporaire au premier administrateur.
- Ouvrez `http://console.localhost:8080` pour la première exécution, puis `http://carbone.localhost:8080`.

Placez les dossiers où vous voulez à la place de `/opt/carbone` (par exemple `~/carbone`) et utilisez les mêmes chemins dans `CARBONE_DIR` et `COMPOSE_FILE`.
