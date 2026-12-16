# Creating the server, in Québec or Montréal

[Français](hosts.md) · English

The client is in Canada, so the data should stay there: the server goes in a Canadian region. Below, for each provider, which region to pick, a machine that fits ([README.en.md](README.en.md#what-you-need): at least 2 cores, 4 GB, 40 GB; 4 cores, 8 GB, 80 GB recommended), and how to open the right ports. Then continue with [self-hosted.en.md](self-hosted.en.md) at its step 1.

> **Check on the provider's own site before ordering.** Region names, machine names and prices below were read on the providers' pages on 13 December 2026. They change, and the pages are the authority: a link is given for each. Prices are not repeated here for that reason. Every cloud console moves its buttons around; the *settings* named here are what matters, not the click path.

All three examples use **Ubuntu Server 24.04 LTS**, a **fixed public IP address** (so the DNS names keep pointing at the server), an **SSH key** (not a password) and a disk of at least 80 GB.

## OVHcloud: a VPS in Québec (Beauharnois)

OVHcloud is a French provider with its own data centre in Beauharnois, Québec, near Montréal. Its VPS offer for Canada states that the VPS is located there.

- Pages: [VPS Canada](https://www.ovhcloud.com/en-ca/vps/vps-canada/) (French: [fr-ca](https://www.ovhcloud.com/fr-ca/vps/vps-canada/)).
- The plans on that page when it was read: **VPS-1** 2 vCPU, 4 GB, 40 GB NVMe (the minimum), **VPS-2** 4 vCPU, 8 GB, 75 GB NVMe (the recommended size; check the disk against your need for documents, or add a volume).
- When ordering, choose the **location: Canada** (Beauharnois), the system **Ubuntu 24.04**, and add your **SSH public key**. Confirm on the order page, before paying, that the location says Canada: the offers for other countries share the same plans.
- The VPS comes with a public IPv4 address, which stays with it. Use it in the DNS records.
- OVHcloud's network firewall is optional. If you do not set it, use `ufw` on the server (step 1.3 of the install guide), and keep SSH limited to your own addresses if you can.
- Connect: `ssh ubuntu@<the address>` (the user name is on the order e-mail; for Ubuntu images it is `ubuntu`).

## Google Cloud: Compute Engine in Montréal

Google's region `northamerica-northeast1` is **Montréal, Québec**; `northamerica-northeast2` is Toronto (not Québec, but also in Canada). Pick Montréal and one of its zones (`northamerica-northeast1-a`, `-b` or `-c`).

- Pages: [Regions and zones](https://cloud.google.com/compute/docs/regions-zones), [machine families](https://cloud.google.com/compute/docs/machine-resource) (the **E2** family is available in every region).
- Machine: **`e2-standard-2`** (2 vCPU, 8 GB) has the recommended memory; use `e2-standard-4` for 4 cores. `e2-medium` (2 shared cores, 4 GB) is the bare minimum.
- Run Docker on a regular **Ubuntu 24.04 LTS** image, not on Container-Optimized OS, which has no package manager for the tools the install needs.
- Make a static address, the machine, and the firewall rule, with the `gcloud` command line (or the same settings in the console):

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

  The project's default network already lets SSH in (port 22). The `describe` command prints the address for the DNS records.
- Note the region again when you create any extra disk or snapshot schedule for backups: they have their own location (choose `northamerica-northeast1` or the multi-region you accept).

## AWS: EC2 or Lightsail in Canada (Central)

The AWS region is **`ca-central-1`, "Canada (Central)"**, in Montréal (it needs no opt-in; `ca-west-1`, Calgary, does). Pick it in the region selector at the top right of the console **before** creating anything, and check that it still says Canada (Central) when you create each resource.

- Pages: [Regions and Availability Zones](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html), [EC2 instance types](https://aws.amazon.com/ec2/instance-types/), [Lightsail pricing](https://aws.amazon.com/lightsail/pricing/).

**EC2** (more control):

- AMI: **Ubuntu Server 24.04 LTS**. Instance type: **`t3.large`** (2 vCPU, 8 GB) for the recommended memory, `t3.medium` (2 vCPU, 4 GB) as the minimum: confirm both on the instance-types page.
- Storage: a **gp3** volume of 80 GB or more.
- Key pair: create one in the region and download it (you cannot get it again).
- Security group, inbound: **22/TCP from your own address only**, **80/TCP** and **443/TCP** from anywhere, **443/UDP** from anywhere (optional).
- After launching, allocate an **Elastic IP** and associate it with the instance, so the address survives a stop. Use that address for the DNS records.
- `ssh -i key.pem ubuntu@<the elastic IP>`.

**Lightsail** (simpler, a fixed monthly price):

- Region: **Canada (Central)**, shown with its zone in the creation form. Platform: Linux/Unix, blueprint **OS only → Ubuntu 24.04**.
- Plan: the **4 GB** plan (2 vCPU, 80 GB SSD) is the minimum, the **8 GB** plan (2 vCPU, 160 GB SSD) the comfortable one. Prices (in US dollars) are on the pricing page.
- Networking tab: attach a **static IP**, and in the IPv4 firewall add the rules **HTTP (80)** and **HTTPS (443)**, plus a custom rule **UDP 443** if you want HTTP/3. Limit SSH (22) to your address if you can.
- Connect with the browser SSH button or with the key Lightsail gives you.

## Before moving on

On the new server:

```sh
sudo apt-get update && sudo apt-get -y upgrade
sudo timedatectl set-timezone America/Toronto    # or the organization's; logs and backups carry it
sudo apt-get install -y unattended-upgrades       # security updates by themselves
```

Then [self-hosted.en.md](self-hosted.en.md), step 1.
