# Installer Plateforme Carbone sur vos propres serveurs

Français · [English](README.en.md)

Ce guide mène l'équipe TI d'une organisation d'un serveur vide à une plateforme en service, sans aucun service hors du contrôle de l'organisation. Rien n'y exige un compte Supabase : la plateforme fonctionne sur la pile open source de Supabase, dans Docker, sur un serveur de votre choix.

| Guide | Ce qu'il couvre |
|---|---|
| **Cette page** | Ce dont vous avez besoin, quelle taille de serveur, quel guide suivre |
| [self-hosted.md](self-hosted.md) | L'installation, pas à pas, sur n'importe quel serveur Linux (et sur votre propre ordinateur, pour l'essayer) |
| [hosts.md](hosts.md) | Créer le serveur au Québec (OVHcloud) ou à Montréal (Google Cloud, AWS) |
| [supabase-cloud.md](supabase-cloud.md) | Au lieu de votre propre Supabase : un projet Supabase Cloud dans la région Canada |
| [operations.md](operations.md) | Mises à jour, sauvegardes et restaurations, vérifications SQL, dépannage |
| [../first-run.md](../first-run.md) (en anglais) | Première configuration : le code d'installation, le premier compte, l'organisation, le premier administrateur |

## Ce que vous aurez

Trois adresses, un nom DNS chacune, toutes servies par un seul conteneur web (Caddy) qui obtient lui-même ses certificats HTTPS :

| Adresse | Ce que c'est |
|---|---|
| `carbone.example.com` | la plateforme, pour l'équipe et les partenaires |
| `console.example.com` | la console des opérateurs, pour les personnes qui installent et exploitent la plateforme |
| `api.example.com` | l'API de Supabase (connexion, données, fichiers), appelée par les deux pages ci-dessus |

Derrière, les conteneurs propres à Supabase : PostgreSQL, Auth (GoTrue), l'API REST (PostgREST), Storage et son service d'images, et la passerelle de Supabase (Envoy). Rien d'autre n'écoute sur Internet : la base de données et la passerelle sont liées à `127.0.0.1`, et le tableau de bord (Studio) est désactivé, sauf si vous l'activez.

La plateforme ne parle qu'à son propre Supabase : sa Content-Security-Policy n'autorise aucune autre adresse, et les pages ne chargent aucun script, aucune police ni aucun traceur externe. Le seul trafic qui quitte le serveur est le courriel qu'Auth envoie par *votre* serveur SMTP et, si vous l'activez, les appels de la synchronisation du calendrier Outlook vers *votre* locataire Microsoft 365.

## Ce dont vous avez besoin

**Un serveur** (ou deux : le conteneur web et Supabase peuvent aussi être séparés, voir [supabase-cloud.md](supabase-cloud.md)).

| | Minimum | Recommandé |
|---|---|---|
| Processeur | 2 cœurs | 4 cœurs |
| Mémoire | 4 Go | 8 Go |
| Disque | 40 Go SSD | 80 Go SSD, davantage si vous conservez beaucoup de documents |
| Système | Linux x86-64 ou arm64 | Ubuntu Server 24.04 LTS (les commandes du guide sont écrites pour lui) |

Le minimum et le recommandé sont ceux de Supabase pour sa pile auto-hébergée. Mesuré sur la pile de cette plateforme au repos : les sept conteneurs utilisent environ 0,6 Go de mémoire et les images occupent environ 5 Go de disque; la base de données démarre à moins de 100 Mo. La première construction de l'image web (la compilation de l'application) est le moment le plus lourd; sur un serveur de 4 Go, un fichier d'échange (swap) de 2 Go est une précaution peu coûteuse.

**Logiciels sur le serveur.** Le `setup.sh` de Supabase installe les quatre premiers sur Ubuntu ou Debian s'ils manquent.

| Logiciel | Version | Utilité |
|---|---|---|
| Docker Engine | 25 ou plus récente (testée avec 29.7) | fait tout fonctionner |
| Plugin Docker Compose | **2.24 ou plus récente** (testée avec 5.4); les versions plus anciennes ne lisent pas la surcouche | |
| git | n'importe laquelle | récupère le code et ses mises à jour depuis GitHub |
| openssl, jq, curl | n'importe lesquelles | le script d'installation de Supabase |
| `psql` (paquet `postgresql-client`) | 14 ou plus récente | applique les migrations, vérifie les sauvegardes |

Node.js et pnpm ne sont **pas** nécessaires sur le serveur : l'image web compile l'application dans Docker (Node 22 et pnpm 9.14.4, figés dans `selfhost/web/Dockerfile`). Ils ne servent qu'aux personnes qui modifient le code : [../development.md](../development.md) (en anglais).

**Un nom de domaine** que vous contrôlez, avec trois enregistrements DNS (A, et AAAA si le serveur a de l'IPv6) pointant vers l'adresse du serveur, un pour chaque adresse ci-dessus. Les ports **80 et 443** (TCP) doivent être joignables depuis Internet, et le 443 en UDP si vous voulez HTTP/3. Caddy obtient et renouvelle lui-même les certificats auprès de Let's Encrypt; il lui faut pour cela une adresse courriel fonctionnelle (`ACME_EMAIL`). Si l'organisation met plutôt fin au TLS dans son propre proxy ou répartiteur de charge, le conteneur web peut parler en HTTP simple : voir `WEB_SCHEME` dans [self-hosted.md](self-hosted.md#derrière-votre-propre-proxy).

**Un serveur SMTP** autorisé à envoyer des courriels pour une adresse d'expéditeur de l'organisation (hôte, port, utilisateur, mot de passe). Auth s'en sert pour les invitations (« choisissez votre mot de passe ») et le « mot de passe oublié ». Le port 465 (TLS dès le départ) et le 587 (STARTTLS) conviennent tous deux. Sans serveur SMTP, la plateforme fonctionne quand même : un administrateur donne à chaque personne un mot de passe temporaire au lieu d'une invitation. Le courrier propre du serveur (`sendmail`) n'est pas utilisé.

**Pour la synchronisation Outlook seulement** (désactivée par défaut) : une application enregistrée dans le propre locataire Microsoft Entra de l'organisation, et un accès HTTPS sortant du serveur vers `login.microsoftonline.com` et `graph.microsoft.com`. Voir [../outlook-sync.md](../outlook-sync.md) (en anglais).

À l'installation et à la mise à jour, Docker télécharge les images de Supabase depuis Docker Hub et le registre de conteneurs de GitHub, et la construction télécharge les paquets npm de l'application (figés par `pnpm-lock.yaml`). Sur un serveur sans accès à Internet, mettez ces ressources en miroir et indiquez le miroir à Docker. En fonctionnement, rien de tout cela n'est utilisé.

## Quelle voie suivre

1. **Tout sur un seul serveur** (la plupart des organisations) : [hosts.md](hosts.md) pour créer le serveur, puis [self-hosted.md](self-hosted.md).
2. **Votre propre serveur existe déjà** (une machine virtuelle dans le centre de données de l'organisation, par exemple) : passez directement à [self-hosted.md](self-hosted.md).
3. **Supabase Cloud au lieu de votre propre Supabase** : [supabase-cloud.md](supabase-cloud.md). La base de données et les fichiers sont alors chez Supabase, au Canada; seul le conteneur web tourne sur votre serveur. C'est le plus rapide à mettre en route, mais c'est un tiers qui détient les données, ce que la voie auto-hébergée évite.
4. **Seulement pour l'essayer sur un ordinateur**, sans domaine : [self-hosted.md](self-hosted.md#sur-votre-propre-ordinateur).

## Où se trouvent les données, et dans quel pays

Tout ce que la plateforme stocke se trouve à deux endroits : la base de données PostgreSQL et les fichiers de Supabase Storage (documents et images). En auto-hébergement, les deux sont sur le serveur que vous avez créé, dans la région que vous avez choisie : c'est ainsi que les données du client restent au Canada. [hosts.md](hosts.md) montre comment choisir la région de Montréal ou de Québec chez chaque fournisseur, et quoi vérifier sur le site du fournisseur, puisque les noms et les offres changent.

## Le modèle de sécurité, en bref

- **Une seule organisation.** La base de données en refuse une deuxième.
- **Les règles d'accès sont dans la base de données**, pas dans l'application : sécurité au niveau des lignes sur chaque table et sur les fichiers, rôles conservés dans des tables (jamais dans le jeton de connexion), de sorte qu'un changement s'applique dès la requête suivante.
- **Deuxième facteur.** Chaque requête exige un code vérifié de l'application d'authentification (TOTP) lorsque le paramètre de l'organisation est activé, et la base de données refuse ce qu'un mot de passe seul a permis d'atteindre. Ce paramètre se choisit à la première configuration et peut être modifié dans la console.
- **Les sessions** se terminent après 6 jours, ou 48 heures sans activité (modifiable dans la console), et une session fermée est refusée immédiatement.
- **L'historique.** Chaque insertion, modification et suppression est inscrite dans `audit_log` avec son auteur; la console tient son propre journal.
- **Les fichiers** sont dans un compartiment privé et s'ouvrent avec des liens valables d'une minute à une heure.
- **Plus de 200 vérifications d'accès automatisées** (`supabase/tests`) que chacun peut exécuter sur une pile jetable : [operations.md](operations.md#exécuter-les-vérifications-sql).
- **Tout le code est visible**, et les mises à jour passent par GitHub, sans jamais vous être imposées.

Le détail complet se trouve dans [../security.md](../security.md) et [../data-and-access.md](../data-and-access.md) (en anglais).
