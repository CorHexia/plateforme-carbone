# Au quotidien : mises à jour, sauvegardes, vérifications, dépannage

Français · [English](operations.en.md)

Pour l'installation autohébergée de [self-hosted.md](self-hosted.md) : la plateforme dans `/opt/carbone/plateforme-carbone`, le dossier de Supabase dans `/opt/carbone/supabase`. (Avec Supabase Cloud, voir [supabase-cloud.md](supabase-cloud.md#6-mises-à-jour-sauvegardes-vérifications).)

## Mises à jour

Les mises à jour viennent de GitHub, quand l'organisation le décide : rien n'est poussé vers le serveur. La plateforme suit la branche `main` de son dépôt; lisez ce qui a changé avant de mettre à jour (`git log --oneline HEAD..origin/main` après un `git fetch`, ou la page du dépôt), et mettez d'abord à jour une copie si l'organisation en a une.

```sh
cd /opt/carbone/plateforme-carbone
SUPABASE_DIR=/opt/carbone/supabase ./scripts/update.sh
```

Le script exécute les étapes suivantes, dans cet ordre, et s'arrête au premier échec :

1. une **sauvegarde** (ci-dessous), pour qu'une mauvaise mise à jour puisse être annulée;
2. `git pull --ff-only` (il refuse si le dossier contient des modifications locales qui seraient écrasées);
3. les **migrations** que la nouvelle version apporte, une transaction chacune (`scripts/db-apply.sh`) : la base de données passe en premier, de sorte que les nouvelles pages ne trouvent jamais une base de données plus ancienne que celle qu'elles attendent;
4. le **conteneur web** est reconstruit (la plateforme et la console sont compilées à partir du nouveau code) et tout ce qui a changé redémarre, avec `docker compose up -d --wait`.

`--no-backup` et `--no-pull` sautent les étapes 1 et 2 (la seconde pour une version copiée à la main). Les personnes qui ont la plateforme ouverte dans un navigateur obtiennent la nouvelle version d'elles-mêmes : la page de connexion se recharge aussitôt, et dans l'application, ce qui se passe est choisi dans la console, sous **Mises à jour** (rien, une bannière ou un rechargement).

Une migration appliquée n'est jamais modifiée : une nouvelle version apporte de nouvelles migrations, et `db-apply.sh` saute celles que la base de données a enregistrées. Une migration n'est **pas** annulée en revenant à une version plus ancienne du code : pour revenir en arrière, restaurez la sauvegarde faite avant la mise à jour (ci-dessous) et basculez sur la version plus ancienne avec `git`.

**Les images propres à Supabase** sont mises à jour séparément, quand Supabase publie une version avec laquelle la plateforme a été vérifiée. Dans `/opt/carbone/supabase`, exécutez le `sh update.sh` de Supabase (il fusionne les nouveaux fichiers compose avec votre `.env` et conserve la surcouche de la plateforme, qui est un fichier distinct), faites d'abord une sauvegarde, vérifiez `docker compose config --quiet`, et exécutez les vérifications SQL sur un environnement jetable de la même version. Gardez `selfhost/test-stack/docker-compose.yml` sur les mêmes versions d'images que le compose de Supabase.

## Sauvegardes

```sh
cd /opt/carbone/plateforme-carbone
SUPABASE_DIR=/opt/carbone/supabase ./scripts/backup.sh /var/backups/carbone
```

Un nouveau dossier par exécution, nommé d'après la date et l'heure, contenant :

| Fichier | Contenu |
|---|---|
| `database.dump` | toute la base de données (`pg_dump`, format personnalisé) : les données, les comptes et leurs applications d'authentification, la liste des fichiers, l'historique |
| `storage-files.tar.gz` | les fichiers de Supabase Storage (documents, images), lus par le conteneur Storage |
| `env` | le `.env` de Supabase : le mot de passe de la base de données et les clés |

Le script s'exécute pendant que la plateforme est utilisée (le dump est une image cohérente de son début, et les fichiers sont copiés juste après : lancez-le la nuit). Les 14 sauvegardes les plus récentes sont conservées (`KEEP=30` pour 30). Le dossier n'est lisible que par son propriétaire : **une sauvegarde contient des données personnelles et les clés**.

Chaque nuit, depuis la crontab de l'administrateur (`crontab -e`) :

```
30 2 * * *  cd /opt/carbone/plateforme-carbone && SUPABASE_DIR=/opt/carbone/supabase ./scripts/backup.sh /var/backups/carbone >> /var/log/carbone-backup.log 2>&1
```

(créez d'abord `/var/log/carbone-backup.log`, avec ce compte comme propriétaire). Une sauvegarde sur le disque même du serveur ne survit pas à la perte du serveur. **Copiez les sauvegardes ailleurs**, chiffrées, vers un autre site ou un autre fournisseur choisi par l'organisation (par exemple avec `rsync` vers une autre machine, ou `rclone` vers un stockage qui lui appartient), et gardez au moins une copie au Canada. Les instantanés du disque entier offerts par les fournisseurs sont un bon complément, pas un remplacement : ils ne sont pas cohérents avec une base de données en fonctionnement.

**Restauration.** Sur le même serveur, pour remettre une installation dans l'état d'une sauvegarde (ce qui s'est passé depuis est perdu) :

```sh
SUPABASE_DIR=/opt/carbone/supabase ./scripts/restore.sh /var/backups/carbone/20261213-023000
```

Le script vous demande de taper `yes`, arrête tout sauf la base de données, charge le dump (`pg_restore --clean`) et les fichiers, puis redémarre la plateforme. Sur un **nouveau serveur** : installez comme dans [self-hosted.md](self-hosted.md) jusqu'à `docker compose up -d` inclusivement, mais mettez d'abord en place le fichier `env` de la sauvegarde à la place du `.env` fraîchement généré (les clés doivent être les mêmes, sinon les sessions des comptes et les secrets stockés ne correspondent pas), gardez-y les réglages de la plateforme, n'appliquez **pas** les migrations, puis exécutez `restore.sh`. Ensuite, `./scripts/db-apply.sh` applique les migrations que le code a gagnées depuis la sauvegarde.

**Testez une restauration** une fois, puis tous les quelques mois, sur une machine jetable : une sauvegarde que personne n'a restaurée n'est qu'un espoir. Les scripts ont été vérifiés ainsi : une installation vidée de ses conteneurs et de ses données, reconstruite, restaurée; les comptes pouvaient se connecter, les fichiers s'ouvraient, toutes les migrations et les tâches planifiées étaient revenues.

## Exécuter les vérifications SQL

`supabase/tests` contient les vérifications d'accès automatisées de la plateforme : plus de 300, réparties en environ 40 fichiers, qui se connectent sous chaque rôle et vérifient ce qu'il peut lire et écrire, que le deuxième facteur est obligatoire, que rien n'est accordé aux visiteurs anonymes, que chaque table a ses règles d'accès, et ainsi de suite. L'équipe TI de l'organisation peut les exécuter, pour vérifier les affirmations faites sur la plateforme, sur un **environnement jetable qui ne contient rien de réel** :

```sh
cd /opt/carbone/plateforme-carbone
./scripts/test-stack.sh
```

Il faut Docker avec Compose et `psql`, mais ni domaine ni compte Supabase. En environ 20 secondes (plus la première fois, pour télécharger les images), le script :

1. démarre une base de données, Auth et Storage dans Docker (les mêmes images que la version autohébergée de Supabase), liés à `127.0.0.1:55432`, avec des mots de passe inventés qui ne valent nulle part ailleurs;
2. applique toutes les migrations;
3. exécute chaque fichier de `supabase/tests`, chacun dans une transaction qui est annulée, et compte les vérifications;
4. supprime les conteneurs et leurs données.

Il se termine par `all tests passed: N checks in M files`, ou `FAILED:` suivi des fichiers en échec (chaque fichier est exécuté, même après un échec). Il utilise ses propres paramètres de connexion, quelles que soient les variables `PG*` du shell, de sorte qu'il ne peut pas atteindre une autre base de données. Autres formes :

```sh
./scripts/test-stack.sh --keep      # le laisser en marche ensuite, pour explorer (psql : ./scripts/test-stack.sh psql)
./scripts/test-stack.sh up | apply | test | down
TEST_DB_PORT=55600 ./scripts/test-stack.sh     # un autre port, si 55432 est pris
```

Exécutez-les après chaque mise à jour sur une machine distincte ou dans l'intégration continue de l'organisation, **jamais sur la base de données de production** : quelques vérifications créent des comptes et des organisations (dans des transactions qui sont annulées), mais rien de ce qui travaille sur des données réelles ne devrait s'exécuter à côté.

## Dépannage

Toutes ces commandes s'exécutent dans `/opt/carbone/supabase`.

| Ce que vous voyez | Où regarder |
|---|---|
| Les pages ne s'ouvrent pas, ou le navigateur avertit au sujet du certificat | `docker compose logs web --tail 100`. Caddy n'a pas pu obtenir de certificat : les trois noms doivent pointer vers ce serveur (`dig +short`), les ports 80 et 443 doivent l'atteindre (le pare-feu du fournisseur, puis `ufw`), `ACME_EMAIL` doit être défini. Let's Encrypt limite les nouvelles tentatives (cinq échecs par heure pour un nom) : corrigez la cause, attendez, puis `docker compose restart web`. |
| `docker compose` indique que `!reset` ou `!override` est inconnu | Compose est plus ancien que 2.24 : mettez à jour les paquets Docker (`docker compose version`). |
| La page de connexion indique que la plateforme n'est pas configurée | La première mise en route n'est pas faite : [../first-run.md](../first-run.md) (en anglais). Si elle a été faite et que la page le dit encore, les migrations ne sont pas appliquées, ou les pages ont été compilées avec un mauvais `SUPABASE_PUBLIC_URL` ou une mauvaise clé : vérifiez `docker compose config` et reconstruisez (`docker compose up -d --build web`). |
| Le navigateur affiche « blocked by Content-Security-Policy » | Les pages ont été compilées avec une autre adresse d'API que celle qui est utilisée. L'adresse de `SUPABASE_PUBLIC_URL` est intégrée aux pages et à la politique : modifiez-la, puis reconstruisez le conteneur web. |
| Un courriel d'invitation n'arrive pas, ou arrive dans le texte générique anglais de Supabase | `docker compose logs auth --tail 100` : une connexion SMTP refusée, un mauvais port (465 est TLS d'emblée, 587 STARTTLS), un expéditeur que le serveur refuse. Un texte générique signifie qu'Auth n'a pas pu récupérer le modèle depuis `http://web:8081` : `docker compose ps` montre si `web` est en bon état, et `docker compose restart auth` réessaie. Auth envoie au plus un courriel par minute à la même adresse. En attendant, un administrateur peut donner un mot de passe temporaire. |
| L'envoi d'un fichier échoue avec une erreur | `docker compose logs storage --tail 100`. Sur un Mac avec Docker Desktop, ajoutez `docker-compose.macos.yml` ([self-hosted.md](self-hosted.md#sur-votre-propre-ordinateur)). Sur un serveur, regardez le disque (`df -h`) et le propriétaire des fichiers. |
| `502` depuis l'adresse de l'API | La passerelle n'est pas démarrée : `docker compose ps`, puis `docker compose logs api-gw rest auth --tail 50`. |
| `Bind for 127.0.0.1:8000 failed: port is already allocated` | Un autre programme occupe le port. Changez `API_GW_HTTP_PORT` (ou `DB_HOST_PORT`) dans le `.env`. Deux installations Supabase ne peuvent pas partager un même serveur : le compose de Supabase donne à ses conteneurs des noms fixes. |
| Le disque se remplit | `docker system df`, puis `docker image prune` pour les images qu'une mise à jour a laissées. La base de données et les fichiers se trouvent sous `volumes/` dans le dossier de Supabase et dans des volumes Docker; le dossier des sauvegardes est un coupable probable (`KEEP`). |
| `db-apply.sh` s'arrête sur une migration | Lisez le message : il nomme la migration et s'arrête là; la base de données garde ce que les précédentes ont fait (une transaction chacune) et celle qui a échoué n'a rien fait. Ne modifiez pas la migration; signalez-la. |
| Une personne a perdu son téléphone, ou le mot de passe de la console | L'administrateur réinitialise l'application d'authentification (Utilisateurs), ou un opérateur le fait (console, Comptes). Si aucun opérateur ne peut se connecter : le SQL dans [../first-run.md](../first-run.md#lost-console-access). |

Journaux : `docker compose logs <service> --since 1h`. Services : `web`, `api-gw`, `auth`, `rest`, `storage`, `imgproxy`, `db`. Tout ce que la plateforme modifie se trouve aussi dans l'historique de l'organisation à l'intérieur de l'application, et chaque action de la console dans le **Journal** de la console.

## Sécurité, pour l'équipe TI

- **Ce qui écoute** : seulement Caddy, sur les ports 80 et 443. La base de données (`127.0.0.1:5432`) et la passerelle de Supabase (`127.0.0.1:8000`) ne sont pas accessibles de l'extérieur; le tableau de bord est désactivé.
- **Ce que l'API expose** : Auth, l'API REST du schéma `public` et Storage, et, seulement avec la synchronisation Outlook, les Edge Functions. Tout le reste répond 404.
- **Secrets** : le `.env` de Supabase (mode 600) contient le mot de passe de la base de données, les clés JWT et le mot de passe SMTP. Gardez-le hors de tout dépôt, et dans le coffre-fort. La clé publiable est la seule clé dans les pages, et la RLS décide ce qu'elle permet.
- **Faites la rotation** du mot de passe de la base de données ou des clés avec les scripts propres à Supabase (`utils/db-passwd.sh`, `utils/rotate-new-api-keys.sh`), puis reconstruisez le conteneur web, puisque la clé publiable est intégrée aux pages.
- **Mises à jour** du système d'exploitation (`unattended-upgrades`) et de Docker : c'est à l'organisation de les appliquer; les versions des images sont fixées par la version de Supabase.
- **Audit** : l'historique de l'application (`audit_log`) et le journal de la console se trouvent dans la base de données et dans chaque sauvegarde.
- **Un point à renforcer ?** Ce qui protège la plateforme, comment le vérifier et comment nous écrire : [../../SECURITY.md](../../SECURITY.md) (en anglais).
