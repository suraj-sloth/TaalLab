# Hosting TaalLab on the music VM

A separate Proxmox VM for music. **Tailscale Serve** gives the app a real HTTPS address, `https://music.<your-tailnet>.ts.net`. It works from your Mac and phone, at home or away, with no domain, no open router ports, no Docker and no Caddy. Why it's set up this way: [DECISIONS.md](../DECISIONS.md) D14–D18.

```
Mac                          music VM (Debian 13)
npm run build  ──rsync──▶    /srv/taallab/site   ◀── tailscale serve (HTTPS :443)
```

The server only delivers files. All audio runs in the browser, so VM size doesn't affect sound or latency.

## 1. Create the VM in Proxmox

**Get the installer.** Copy the "netinst" amd64 ISO link from debian.org. In Proxmox, go to your node → **local** storage → **ISO Images** → **Download from URL**, paste the link and click **Query URL**, then **Download**.

**Run the Create VM wizard** (top right). Anything not listed here, leave as it is.

| Tab | Setting |
|---|---|
| General | Name `music` (the VM can host other music projects too). The VM ID can be anything free, e.g. 120. |
| OS | ISO image: the Debian ISO. Type: Linux. |
| System | Machine `q35`, a modern PCIe chipset that GPU passthrough needs later; the default i440fx also works for now. Tick **Qemu Agent**, so Proxmox shows the VM's IP, shuts it down cleanly and takes consistent backups (the agent itself is installed in step 3). |
| Disks | Size **32 GB**, bus SCSI. Tick **Discard** (gives freed space back to thin storage such as local-lvm or ZFS). Optional: **SSD emulation**, which only appears after ticking **Advanced** at the bottom of the wizard; it's harmless and only matters if the host disk really is an SSD. |
| CPU | 1 socket, **2 cores**, type **host** |
| Memory | **2048 MB** |
| Network | Bridge `vmbr0`, model **VirtIO** |
| Confirm | Tick **Start after created**. |

Before you click Finish, check that the host has 2 GB RAM and 2 cores to spare next to your other VMs: look at your node's **Summary** page.

**Install Debian** (open the VM's **Console**):
- Hostname: `music`.
- Root password: **leave it empty**. Debian then gives your own user `sudo` rights, which is simpler and safer than logging in as root.
- Create your user, then pick Guided partitioning → use entire disk → all files in one partition.
- Software selection: untick the desktop and GNOME; keep only **SSH server** and **standard system utilities**.
- Install GRUB on the disk (`/dev/sda`), then let it reboot.

**After the install:**
- **Hardware → CD/DVD Drive → Do not use any media** (remove the ISO).
- **Options → Start at boot → Yes.**
- **Datacenter → Backup → Add**: a nightly backup that includes this VM.
- Find the IP: run `ip a` in the console, or look at the VM's Summary page once the guest agent is installed (step 3). Then `ssh you@<ip>` from your Mac.

**Later, for a stem-separation backend:** 4–8 cores, 8 GB+ RAM, and a second disk for samples and projects. If you have a GPU, it may make more sense to run stem separation on the AI VM (see below).

## 2. Tailscale admin page (once)

At https://login.tailscale.com/admin/dns:
- turn on **MagicDNS**;
- turn on **HTTPS Certificates**.

Your tailnet name (`<something>.ts.net`) is shown on that page.

## 3. Set up the VM (over SSH)

```bash
# Basics
sudo apt update && sudo apt install -y qemu-guest-agent rsync curl
sudo systemctl enable --now qemu-guest-agent

# Tailscale
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up --hostname=music --operator=$USER   # opens a login link; operator = your user can run tailscale serve

# Folder the Mac deploys into
sudo mkdir -p /srv/taallab/site && sudo chown -R "$USER" /srv/taallab

# Serve it over HTTPS. --bg keeps it running after reboots.
sudo tailscale serve --bg /srv/taallab/site
tailscale serve status                     # shows the https://… address
```

## 4. On the Mac

```bash
# Password-less SSH (skip if you already have a key)
ssh-keygen -t ed25519
ssh-copy-id you@<vm-ip>
```

Add this to `~/.ssh/config`, so "music" works as a name:

```
Host music
    HostName <vm-ip>
    User you
```

Then fill in the two values:

```bash
cp deploy/.env.example deploy/.env
```

Both the Mac and your phone need the Tailscale app, logged in to the same account.

## 5. Deploy

```bash
./deploy/deploy.sh          # build + upload; run it after every change
```

Open `https://music.<your-tailnet>.ts.net`. The very first request can take a few seconds while the certificate is issued. After a deploy, hard-reload open tabs (Cmd-Shift-R).

## Troubleshooting

- **No HTTPS or certificate errors:** check that HTTPS Certificates is on in the Tailscale admin page, then run `tailscale serve status` on the VM.
- **Mic or audio doesn't start:** the page must be opened through `https://…ts.net`, not an IP address.
- **Old version still showing:** hard-reload. Tailscale Serve can't send cache rules; if this gets annoying, switch to Caddy (below).

## Later

- **Heavy AI jobs (stem separation with Demucs):** you already have an AI-compute VM. If it has the GPU (one GPU can only be given to one VM at a time), run Demucs there as a small service and let the music VM call it. Not decided yet; it gets a DECISIONS.md entry when we build it.
- **Backend** (saved projects, BPM/key analysis), running on port 8080:
  `sudo tailscale serve --bg --set-path /api http://localhost:8080`
- **Switch to Caddy:** needed for custom headers (COOP/COEP for WebAssembly threads, cache rules) or compression. Ready-made config in [caddy/](caddy/), with steps at the top of `caddy/compose.yaml`. See DECISIONS.md D17.
- **Public link for friends:** Tailscale Funnel (`tailscale funnel`), or Vercel alongside the homelab. See DECISIONS.md D14.
