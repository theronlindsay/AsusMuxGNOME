# ASUS GPU Switcher

A GNOME Shell quick settings extension to switch between ASUS laptop GPU modes (Integrated, Hybrid, and NVIDIA). Requires [asusctl](https://gitlab.com/asus-linux/asusctl) and the asus-armoury driver.

![Screenshot placeholder — add screenshot.png to the repo and update this line](./screenshot.png)

## Requirements

- GNOME Shell 49 or 50
- `asusctl` with armoury support
- ASUS laptop with a supported GPU mux

## Install

### One-liner

```bash
curl -fsSL https://raw.githubusercontent.com/theronlindsay/AsusMuxGNOME/main/install.sh | bash
```

### Manual install

1. Clone or download this repository.
2. Copy the extension files into your local GNOME Shell extensions directory:

   ```bash
   mkdir -p ~/.local/share/gnome-shell/extensions/asusmux@theronlindsay.dev
   cp extension.js metadata.json ~/.local/share/gnome-shell/extensions/asusmux@theronlindsay.dev/
   ```

3. Enable the extension (optional; you can also use the Extensions app):

   ```bash
   gnome-extensions enable asusmux@theronlindsay.dev
   ```

## After installation

**Log out and log back in**, or restart your computer, so GNOME Shell discovers and loads the extension.

If the extension does not appear in Quick Settings after install, use a full session restart.

## Usage

Open GNOME Quick Settings (system menu) and use the GPU mode toggle to switch between Integrated, Hybrid, and NVIDIA. Switching modes may require a reboot depending on your hardware and driver setup.

## License

See the repository for license information.
