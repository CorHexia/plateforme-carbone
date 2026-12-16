<p align="center">
  <img src="docs/images/banner-fr.webp" alt="Plateforme Carbone : le bilan carbone de chaque ferme, ses pratiques de réduction, ses projets et ses partenaires, au même endroit." width="100%">
</p>

<p align="center"><b>Français</b> · <a href="README.en.md">English</a></p>

## Organiser, suivre, rendre des comptes

Plateforme Carbone accompagne les organisations agricoles (coopératives, regroupements de producteurs, services-conseils) dans leurs programmes de décarbonation.

Un programme, ce sont des dizaines de fermes, des projets, des partenaires, des échéances et des preuves à conserver. Plateforme Carbone range tout cela au même endroit et montre, à tout moment, où en est chaque chose : ce qui est fait, ce qui avance, ce qui attend, ce qui est en retard. Chaque personne voit exactement ce qu'elle a le droit de voir, et chaque modification garde son auteur.

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>🗂️ Organiser</h3>
      Producteurs, fermes, projets, partenaires et documents : chaque chose a sa fiche, reliée aux autres, et se retrouve en quelques secondes.
    </td>
    <td width="33%" valign="top">
      <h3>🧭 Suivre</h3>
      Où en est chaque ferme et chaque projet, d'un coup d'œil : bilans carbone consignés année après année, pratiques adoptées et leurs preuves, livrables, échéances, retards.
    </td>
    <td width="33%" valign="top">
      <h3>🤝 Rendre des comptes</h3>
      Un portail pour chaque partenaire, l'historique de chaque modification et des exports Excel : ce qu'un bailleur ou un vérificateur demande.
    </td>
  </tr>
</table>

> **Un outil de suivi, pas un calculateur.** Les bilans carbone se font avec vos conseillers et vos outils ; la plateforme en consigne les résultats, année après année, et les relie aux fermes, aux pratiques et aux projets. Son rôle : que rien ne se perde, et que toute l'équipe sache où elle en est.

## En images

<p align="center">
  <img src="docs/images/overview-fr.webp" alt="Vue d'ensemble : projets, livrables et bilan carbone du programme" width="100%">
  <br><sub><b>Vue d'ensemble</b> : le programme en un coup d'œil</sub>
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/deliverables-fr.webp" alt="Liste des livrables"><br><sub><b>Livrables</b> : étapes, avancement, échéances et retards</sub></td>
    <td width="50%"><img src="docs/images/tracking-fr.webp" alt="Suivi du programme"><br><sub><b>Suivi du programme</b> : bilans, plans et pratiques de chaque ferme</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/farm-night-fr.webp" alt="Fiche d'une ferme, thème sombre"><br><sub><b>Fiche d'une ferme</b> : ici en thème Nuit, un des six thèmes</sub></td>
    <td width="50%"><img src="docs/images/calendar-fr.webp" alt="Calendrier de l'équipe"><br><sub><b>Calendrier</b> de l'équipe, synchronisable avec Outlook</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/phone-fr.webp" alt="La plateforme sur téléphone" width="100%">
  <br><sub><b>Sur téléphone</b> : une mise en page à part, sans défilement de côté</sub>
</p>

## Ce qu'elle contient

- **Producteurs et fermes** : contacts, productions, cheptel par année, intrants, transfert d'une ferme avec son historique.
- **Suivi du programme** : pour chaque ferme, le bilan de référence puis les bilans de suivi, les pratiques adoptées, leurs preuves, les réductions observées et les incitatifs ; et ce qu'il reste à recevoir ou à vérifier.
- **Projets** : partenaires, intervenants externes (vérificateurs, laboratoires…), fermes inscrites, et un **portail partenaire** où chacun ne voit que ses projets et les documents partagés avec lui.
- **Livrables** : des étapes pondérées, l'avancement en pourcentage, les retards et les blocages.
- **Documents et photos** : versions, catégories, liens vers une ferme, un projet ou un partenaire.
- **Calendrier** d'équipe, avec la synchronisation Outlook dans les deux sens si l'organisation l'active.
- **Notes privées**, **Bibliothèque** de références et de liens, **Exports Excel** à partir de modèles enregistrés.
- **Estimation indicative** : sur la fiche d'une ferme, un ordre de grandeur des émissions à partir du cheptel et des intrants (GIEC 2006, niveau 1). Un repère, qui ne remplace pas un bilan carbone.
- **Historique complet**, recherche rapide (Ctrl K), six thèmes dont un sombre, français et anglais.
- **Console des opérateurs** : un site à part pour la première configuration, les comptes, la sécurité et les mises à jour.

## La confiance, en bref

- 🔒 **Les règles d'accès vivent dans la base de données** (sécurité au niveau des lignes sur chaque table et chaque fichier), pas seulement dans l'application.
- 🔑 **Double authentification** (application d'authentification) exigée par la base, réglable par l'organisation.
- 🏠 **Aucun service externe** : les pages ne parlent qu'à leur propre Supabase, sans script, police ni traceur venu d'ailleurs.
- 🕓 **Tout est consigné** : chaque ajout, modification et suppression, avec son auteur.
- ✅ **Plus de 350 vérifications automatiques** des accès, que n'importe qui peut lancer.
- 👀 **Tout le code est ici**, et les mises à jour passent par GitHub quand l'organisation le décide.

Le détail : [docs/security.md](docs/security.md), [docs/data-and-access.md](docs/data-and-access.md), et [SECURITY.md](SECURITY.md) : comment elle est protégée et vérifiée, et comment nous écrire si vous pensez qu'un point mérite d'être renforcé.

## Installer

Deux installations recommandées. Toutes deux gardent les données au Canada.

| | ☁️ Supabase Cloud | 🖥️ Supabase autohébergé |
|---|---|---|
| **Les données** | chez Supabase, région **Canada (Central)**, à Montréal | sur **votre** serveur, là où vous le placez |
| **Ce qu'il faut** | un projet Supabase (forfait payant conseillé) et un petit serveur pour le site | un serveur Linux : 2 cœurs, 4 Go de mémoire, 40 Go de disque |
| **Idéal pour** | démarrer vite, sans gérer de base de données | garder tout chez soi |
| **Guide complet** | [supabase-cloud.md](docs/install/supabase-cloud.md) | [self-hosted.md](docs/install/self-hosted.md) |

Dans les deux cas, il vous faut aussi un nom de domaine et, de préférence, un serveur SMTP pour les courriels d'invitation. Les exemples ci-dessous utilisent `carbone.example.com` (la plateforme), `console.example.com` (la console) et `api.example.com` (l'API).

### ☁️ Option 1 : Supabase Cloud, au Canada

1. **Créez le projet** sur [supabase.com/dashboard](https://supabase.com/dashboard). Dans **Region**, choisissez **Canada (Central)** : la région ne peut plus changer ensuite. Notez le *Project URL* et la *publishable key* (Project Settings → API Keys).
2. **Réglez la connexion** dans le tableau de bord : inscriptions fermées, adresses de la plateforme et de la console, application d'authentification (TOTP) active, votre serveur SMTP et les modèles de courriel de `supabase/templates/`. La liste exacte : [étape 3 du guide](docs/install/supabase-cloud.md#3-réglages-dans-le-tableau-de-bord-de-supabase).
3. **Créez la base**, depuis n'importe quel ordinateur muni de `git` et `psql`, avec la chaîne *Session pooler* de **Connect** :

   ```sh
   git clone https://github.com/CorHexia/plateforme-carbone.git && cd plateforme-carbone
   export PGHOST='<hôte du pooler>' PGPORT=5432 PGUSER='postgres.<ref>' PGDATABASE=postgres PGSSLMODE=require
   read -rs PGPASSWORD && export PGPASSWORD     # le mot de passe de la base, sans l'afficher
   ./scripts/db-apply.sh
   ```

4. **Mettez le site en ligne** sur un petit serveur avec Docker (voir [Héberger le site](#héberger-le-site)) :

   ```sh
   git clone https://github.com/CorHexia/plateforme-carbone.git && cd plateforme-carbone
   cp selfhost/env.web.example selfhost/.env
   nano selfhost/.env        # SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, PLATFORM_DOMAIN, CONSOLE_DOMAIN, ACME_EMAIL
   docker compose -f selfhost/docker-compose.web.yml up -d --build --wait
   ```

5. **Première configuration** : lisez le code d'installation (`psql -c "select code from private.setup;"`), ouvrez `https://console.example.com` et laissez-vous guider (étape 6 ci-dessous).

### 🖥️ Option 2 : Supabase autohébergé, dans Docker

1. **Le serveur** : Ubuntu Server 24.04 au Canada ([où le créer](#où-lhéberger-au-canada)), trois noms DNS qui pointent vers lui (`carbone.`, `console.`, `api.`), et les ports 80 et 443 ouverts.
2. **Le code et Supabase** :

   ```sh
   sudo apt-get update && sudo apt-get install -y git curl postgresql-client
   sudo install -d -o "$USER" -g "$USER" /opt/carbone && cd /opt/carbone
   git clone https://github.com/CorHexia/plateforme-carbone.git
   curl -fsSL https://raw.githubusercontent.com/supabase/supabase/self-hosted/v0.8.6/docker/setup.sh -o supabase-setup.sh
   sh supabase-setup.sh --ref self-hosted/v0.8.6 --project-dir supabase
   ```

   Le script de Supabase installe Docker au besoin, génère les mots de passe et les clés, puis pose quatre questions (vos trois adresses). **Gardez une copie de `supabase/.env` en lieu sûr.**
3. **Les réglages** : dans `supabase/.env`, les valeurs de l'[étape 3 du guide](docs/install/self-hosted.md#3-paramètres) (inscriptions fermées, adresse de la console, schéma exposé, votre SMTP), puis les réglages de la plateforme (les trois noms et une adresse courriel pour les certificats) :

   ```sh
   cd /opt/carbone/supabase
   sed -i '/^COMPOSE_FILE=/d' .env
   cat ../plateforme-carbone/selfhost/env.example >> .env
   nano .env                 # l'étape 3 du guide, puis PLATFORM_DOMAIN, CONSOLE_DOMAIN, API_DOMAIN, ACME_EMAIL
   ```

4. **Démarrer** (Supabase, puis le site avec ses certificats HTTPS) :

   ```sh
   docker compose up -d --build --wait
   ```

5. **La base de données** :

   ```sh
   cd /opt/carbone/plateforme-carbone
   export SUPABASE_DIR=/opt/carbone/supabase
   . scripts/db-env.sh && ./scripts/db-apply.sh
   ```

6. **Première configuration** :

   ```sh
   psql -c "select code from private.setup;"
   ```

   Ouvrez `https://console.example.com` et entrez ce code. La console vous guide : votre compte d'opérateur, le nom et le logo de l'organisation, la double authentification, puis le premier administrateur de la plateforme. Il se connecte ensuite à `https://carbone.example.com`. Le détail : [docs/first-run.md](docs/first-run.md).

Pour l'essayer d'abord sur votre ordinateur : [sur votre propre ordinateur](docs/install/self-hosted.md#sur-votre-propre-ordinateur).

### Une autre base de données ?

La plateforme est conçue pour PostgreSQL avec Supabase : les règles d'accès, l'historique et la double authentification vivent dans la base. Vous préférez un **PostgreSQL indépendant** (sans Supabase), une **autre base SQL** (SQL Server, MySQL…) ou **MongoDB** ? Écrivez-nous à **[contact@corhexia.com](mailto:contact@corhexia.com)** : nous vous proposerons l'architecture adaptée.

## Héberger le site

Le « site », ce sont deux ensembles de pages : **la plateforme** (pour l'équipe et les partenaires) et **la console** (pour les opérateurs). Ces pages ne contiennent aucune donnée : elles parlent à Supabase.

| Façon | Quand la choisir | Comment |
|---|---|---|
| ⭐ **Le conteneur web fourni** (recommandé) | presque toujours | Un seul conteneur (Caddy) construit les deux sites, obtient et renouvelle les certificats HTTPS (Let's Encrypt) et envoie les en-têtes de sécurité. Installé par l'option 1 ou 2 ci-dessus. |
| **Derrière votre proxy** | votre organisation gère déjà les certificats (répartiteur de charge, proxy) | Le même conteneur, en HTTP simple : `WEB_SCHEME=http://` et `WEB_HTTP_PORT=8080` dans le `.env`. [Détails](docs/install/self-hosted.md#derrière-votre-propre-proxy) |
| **Votre propre serveur web** | nginx, Apache, IIS ou un hébergement de fichiers statiques | Construisez les pages (ci-dessous) et servez-les comme des fichiers statiques. Les adresses passent après un `#` : aucune règle de réécriture n'est nécessaire. |

Pour votre propre serveur web, avec Node 22 et pnpm :

```sh
pnpm install --frozen-lockfile
export VITE_SUPABASE_URL=https://api.example.com VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…
export VITE_PLATFORM_URL=https://carbone.example.com/ VITE_CONSOLE_URL=https://console.example.com/
pnpm build              # dist/          → carbone.example.com
pnpm console:build      # console/dist/  → console.example.com
```

Ces quatre réglages peuvent aussi aller dans un fichier `.env.local`, copié de [.env.example](.env.example). Chaque dossier contient un fichier `security-headers.caddy` : reprenez ses en-têtes (Content-Security-Policy, HSTS, X-Frame-Options…) dans la configuration de votre serveur, en HTTPS.

### Où l'héberger, au Canada

| Fournisseur | Où | Guide |
|---|---|---|
| OVHcloud | un VPS à Beauharnois, au Québec | [hosts.md](docs/install/hosts.md#ovhcloud--un-vps-au-québec-beauharnois) |
| Google Cloud | Compute Engine à Montréal (`northamerica-northeast1`) | [hosts.md](docs/install/hosts.md#google-cloud--compute-engine-à-montréal) |
| AWS | EC2 ou Lightsail, région Canada (Central), à Montréal | [hosts.md](docs/install/hosts.md#aws--ec2-ou-lightsail-dans--canada-central-) |

N'importe quel serveur Linux avec Docker convient aussi, y compris dans votre propre salle de serveurs.

## Mettre à jour et vérifier

```sh
cd /opt/carbone/plateforme-carbone
SUPABASE_DIR=/opt/carbone/supabase ./scripts/update.sh    # sauvegarde, git pull, migrations, nouveau site
./scripts/test-stack.sh                                   # toutes les vérifications d'accès, sur une base jetable
```

Avec Supabase Cloud : `git pull`, puis `./scripts/db-apply.sh`, puis reconstruire le conteneur web. Sauvegardes, restauration et dépannage : [Au quotidien](docs/install/operations.md).

## Documentation

| Document | Sujet |
|---|---|
| [docs/install/](docs/install/) | installer, mettre à jour, sauvegarder, vérifier (français et anglais) |
| [docs/first-run.md](docs/first-run.md) | première configuration, console, perte d'accès |
| [docs/architecture.md](docs/architecture.md) | le vocabulaire, les fiches, l'estimation indicative en détail |
| [docs/data-and-access.md](docs/data-and-access.md) · [docs/security.md](docs/security.md) | tables, rôles et accès ; connexion, sessions, console |
| [docs/program.md](docs/program.md) | projets, pratiques, incitatifs, estimation indicative |
| [docs/development.md](docs/development.md) · [docs/interface.md](docs/interface.md) | travailler sur le code ; conventions de l'interface |
| [Livrables](docs/deliverables.md) · [Exports](docs/exports.md) · [Bibliothèque](docs/library.md) · [Notes](docs/notes.md) · [Outlook](docs/outlook-sync.md) | les modules |

Les documents de conception sont en anglais.

## Licence : Apache 2.0, usage commercial compris

Plateforme Carbone est distribuée sous la [licence Apache 2.0](LICENSE). En clair :

**✅ Vous pouvez**

- l'utiliser dans une entreprise, une coopérative ou un organisme public, **y compris à des fins commerciales** ;
- la modifier et l'adapter à votre programme ;
- l'installer, l'héberger ou la maintenir pour des clients, et **facturer ces services** ;
- la redistribuer, modifiée ou non, gratuitement ou contre paiement ;
- garder vos modifications privées : rien ne vous oblige à les publier.

Chaque contributeur vous accorde aussi une licence sur ses brevets liés à sa contribution.

**📋 À condition de**

- joindre une copie de la licence ([LICENSE](LICENSE)) à ce que vous redistribuez ;
- conserver les avis de droit d'auteur et le fichier [NOTICE](NOTICE) ;
- indiquer clairement les fichiers que vous avez modifiés.

**🚫 La licence ne donne pas**

- le droit d'utiliser les noms et logos de CorHexia ou de Plateforme Carbone pour présenter votre propre produit ;
- de garantie : le logiciel est fourni « tel quel ».

Ceci est un résumé, pas un avis juridique : seul le texte de [LICENSE](LICENSE) fait foi. Les données et méthodes de tiers incluses (liste des municipalités, méthode du GIEC…) sont indiquées dans [NOTICE](NOTICE).

## Nous joindre

Une question, une installation à faire, un hébergement ou une adaptation à prévoir : **[contact@corhexia.com](mailto:contact@corhexia.com)**.
Pour tout ce qui touche la sécurité, voyez [SECURITY.md](SECURITY.md).

<p align="center"><sub>Copyright 2026 CorHexia · Apache License 2.0</sub></p>
