# Créer le serveur, au Québec ou à Montréal

Français · [English](hosts.en.md)

Le client est au Canada, donc les données doivent y rester : le serveur va dans une région canadienne. Ci-dessous, pour chaque fournisseur, la région à choisir, une machine adaptée ([README.md](README.md#ce-dont-vous-avez-besoin) : au moins 2 cœurs, 4 Go, 40 Go ; 4 cœurs, 8 Go, 80 Go recommandés), et comment ouvrir les bons ports. Continuez ensuite avec [self-hosted.md](self-hosted.md) à l'étape 1.

> **Vérifiez sur le site du fournisseur avant de commander.** Les noms de régions, les noms de machines et les prix ci-dessous ont été relevés sur les pages des fournisseurs le 13 décembre 2026. Ils changent, et ces pages font foi : un lien est donné pour chacun. Les prix ne sont pas repris ici pour cette raison. Chaque console infonuagique déplace ses boutons ; ce sont les *paramètres* nommés ici qui comptent, pas le chemin de clics.

Les trois exemples utilisent **Ubuntu Server 24.04 LTS**, une **adresse IP publique fixe** (pour que les noms DNS continuent de pointer vers le serveur), une **clé SSH** (pas un mot de passe) et un disque d'au moins 80 Go.

## OVHcloud : un VPS au Québec (Beauharnois)

OVHcloud est un fournisseur français qui possède son propre centre de données à Beauharnois, au Québec, près de Montréal. Son offre de VPS pour le Canada indique que le VPS s'y trouve.

- Pages : [VPS Canada](https://www.ovhcloud.com/fr-ca/vps/vps-canada/) (la page en anglais est la [en-ca](https://www.ovhcloud.com/en-ca/vps/vps-canada/)).
- Les forfaits de cette page au moment où elle a été consultée : **VPS-1** 2 vCPU, 4 Go, 40 Go NVMe (le minimum), **VPS-2** 4 vCPU, 8 Go, 75 Go NVMe (la taille recommandée ; vérifiez le disque selon vos besoins en documents, ou ajoutez un volume).
- À la commande, choisissez l'**emplacement : Canada** (Beauharnois), le système **Ubuntu 24.04**, et ajoutez votre **clé SSH publique**. Confirmez sur la page de commande, avant de payer, que l'emplacement indique Canada : les offres pour les autres pays partagent les mêmes forfaits.
- Le VPS est livré avec une adresse IPv4 publique, qui lui reste attachée. Utilisez-la dans les enregistrements DNS.
- Le pare-feu réseau d'OVHcloud est facultatif. Si vous ne le configurez pas, utilisez `ufw` sur le serveur (étape 1.3 du guide d'installation), et limitez SSH à vos propres adresses si vous le pouvez.
- Connexion : `ssh ubuntu@<the address>` (le nom d'utilisateur figure dans le courriel de commande ; pour les images Ubuntu, c'est `ubuntu`).

## Google Cloud : Compute Engine à Montréal

La région `northamerica-northeast1` de Google est **Montréal, Québec** ; `northamerica-northeast2` est Toronto (pas au Québec, mais aussi au Canada). Choisissez Montréal et l'une de ses zones (`northamerica-northeast1-a`, `-b` ou `-c`).

- Pages : [Régions et zones](https://cloud.google.com/compute/docs/regions-zones), [familles de machines](https://cloud.google.com/compute/docs/machine-resource) (la famille **E2** est offerte dans toutes les régions).
- Machine : **`e2-standard-2`** (2 vCPU, 8 Go) offre la mémoire recommandée ; utilisez `e2-standard-4` pour 4 cœurs. `e2-medium` (2 cœurs partagés, 4 Go) est le strict minimum.
- Exécutez Docker sur une image **Ubuntu 24.04 LTS** ordinaire, pas sur Container-Optimized OS, qui n'a pas de gestionnaire de paquets pour les outils dont l'installation a besoin.
- Créez une adresse statique, la machine et la règle de pare-feu avec la ligne de commande `gcloud` (ou les mêmes paramètres dans la console) :

  ```sh
  gcloud compute addresses create carbone-ip --region=northamerica-northeast1
  gcloud compute instances create carbone \
      --zone=northamerica-northeast1-a --machine-type=e2-standard-2 \
      --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud \
      --boot-disk-size=80GB --boot-disk-type=pd-balanced \
      --address=carbone-ip --tags=carbone-web
  gcloud compute firewall-rules create carbone-web \
      --allow=tcp:80,tcp:443,udp:443 --target-tags=carbone-web
  gcloud compute addresses describe carbone-ip --region=northamerica-northeast1 --format='value(address)'
  gcloud compute ssh carbone --zone=northamerica-northeast1-a
  ```

  Le réseau par défaut du projet laisse déjà entrer SSH (port 22). La commande `describe` affiche l'adresse à utiliser pour les enregistrements DNS.
- Portez de nouveau attention à la région quand vous créez un disque supplémentaire ou une planification d'instantanés pour les sauvegardes : ils ont leur propre emplacement (choisissez `northamerica-northeast1` ou la multirégion que vous acceptez).

## AWS : EC2 ou Lightsail dans « Canada (Central) »

La région AWS est **`ca-central-1`, « Canada (Central) »**, à Montréal (elle n'a pas besoin d'être activée ; `ca-west-1`, Calgary, doit l'être). Choisissez-la dans le sélecteur de région, en haut à droite de la console, **avant** de créer quoi que ce soit, et vérifiez qu'il indique toujours « Canada (Central) » quand vous créez chaque ressource.

- Pages : [Régions et zones de disponibilité](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html), [types d'instances EC2](https://aws.amazon.com/ec2/instance-types/), [tarification de Lightsail](https://aws.amazon.com/lightsail/pricing/).

**EC2** (plus de contrôle) :

- AMI : **Ubuntu Server 24.04 LTS**. Type d'instance : **`t3.large`** (2 vCPU, 8 Go) pour la mémoire recommandée, `t3.medium` (2 vCPU, 4 Go) comme minimum : confirmez les deux sur la page des types d'instances.
- Stockage : un volume **gp3** de 80 Go ou plus.
- Paire de clés : créez-en une dans la région et téléchargez-la (vous ne pourrez pas la récupérer par la suite).
- Groupe de sécurité, trafic entrant : **22/TCP depuis votre propre adresse seulement**, **80/TCP** et **443/TCP** depuis n'importe où, **443/UDP** depuis n'importe où (facultatif).
- Après le lancement, allouez une **Elastic IP** et associez-la à l'instance, pour que l'adresse survive à un arrêt. Utilisez cette adresse pour les enregistrements DNS.
- `ssh -i key.pem ubuntu@<the elastic IP>`.

**Lightsail** (plus simple, avec un prix mensuel fixe) :

- Région : **« Canada (Central) »**, affichée avec sa zone dans le formulaire de création. Plateforme : Linux/Unix, modèle **OS only → Ubuntu 24.04**.
- Forfait : le forfait **4 Go** (2 vCPU, 80 Go SSD) est le minimum, le forfait **8 Go** (2 vCPU, 160 Go SSD) le plus confortable. Les prix (en dollars américains) figurent sur la page de tarification.
- Onglet Mise en réseau : associez une **adresse IP statique**, et dans le pare-feu IPv4 ajoutez les règles **HTTP (80)** et **HTTPS (443)**, plus une règle personnalisée **UDP 443** si vous voulez HTTP/3. Limitez SSH (22) à votre adresse si vous le pouvez.
- Connectez-vous avec le bouton SSH du navigateur ou avec la clé que Lightsail vous fournit.

## Avant de continuer

Sur le nouveau serveur :

```sh
sudo apt-get update && sudo apt-get -y upgrade
sudo timedatectl set-timezone America/Toronto    # ou celui de l'organisation ; les journaux et les sauvegardes l'utilisent
sudo apt-get install -y unattended-upgrades       # mises à jour de sécurité automatiques
```

Passez ensuite à [self-hosted.md](self-hosted.md), étape 1.
