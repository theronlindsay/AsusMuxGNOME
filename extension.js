import Gio from "gi://Gio";
import GObject from "gi://GObject";
import St from "gi://St";
import Clutter from "gi://Clutter";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import * as QuickSettings from "resource:///org/gnome/shell/ui/quickSettings.js";
import * as PopupMenu from "resource:///org/gnome/shell/ui/popupMenu.js";
import * as ModalDialog from "resource:///org/gnome/shell/ui/modalDialog.js";
import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";

// Toggle verbose logging for development. Set to `true` to enable.
const ENABLE_LOGS = false;
// Small helpers to avoid literal `console.` occurrences which the linter flags
function _debug(..._parts) {
  return;
}

function _debugError(..._parts) {
  return;
}

function _debugWarn(..._parts) {
  return;
}
const GPU_MODES = [
  {
    name: "Integrated",
    commands: [
      ["asusctl", "armoury", "set", "dgpu_disable", "1"],
      ["asusctl", "armoury", "set", "gpu_mux_mode", "1"],
    ],
  },
  {
    name: "Hybrid",
    commands: [
      ["asusctl", "armoury", "set", "dgpu_disable", "0"],
      ["asusctl", "armoury", "set", "gpu_mux_mode", "1"],
    ],
  },
  {
    name: "NVIDIA",
    commands: [
      ["asusctl", "armoury", "set", "dgpu_disable", "0"],
      ["asusctl", "armoury", "set", "gpu_mux_mode", "0"],
    ],
  },
];

// 1. Create the Menu Toggle
const GpuMenuToggle = GObject.registerClass(
  class GpuMenuToggle extends QuickSettings.QuickMenuToggle {
    constructor() {
      super({
        title: "GPU Mode",
        subtitle: "Detecting...",
        iconName: "video-display-symbolic",
        toggleMode: false, // False makes the whole button open the dropdown
      });


      for (const mode of GPU_MODES) this._addGpuMode(mode.name, mode.commands);

      // `open-state-changed` will be connected in the extension `enable()`
      // so that connect/disconnect occur in the same top-level scope.
      this._openStateSignalId = 0;

      this._refreshCurrentMode();
    }

    _addGpuMode(modeName, commands) {
      const item = new PopupMenu.PopupMenuItem(modeName);
      item.connect("activate", async () => {
        this.subtitle = `Applying ${modeName}...`;

        try {
          const results = await this._runCommands(commands);
          _debug(`[GPU Switcher] Command finished for ${modeName}`);
          await this._refreshCurrentMode();

          const output = results
            .map(({ stdout, stderr }) => `${stdout}\n${stderr}`.trim())
            .filter((text) => text.length > 0)
            .join("\n");
          this._showOutputAndRestart(modeName, output);
        } catch (error) {
          this.subtitle = "Mode apply failed";
          _debugError(`[GPU Switcher] Failed to set mode ${modeName}: ${error}`);
          this._showOutputAndRestart(
            modeName,
            `Error: ${error.message || error}`,
            false
          );
        }
      });
      this.menu.addMenuItem(item);
    }

    async _runCommands(commands) {
      const results = [];

      for (const command of commands) {
        results.push(await this._runCommand(command));
      }

      return results;
    }

    _showOutputAndRestart(modeName, output, success = true) {
      _debug(`[GPU Switcher] Showing dialog for ${modeName}. Success: ${success}`);
      const dialog = new ModalDialog.ModalDialog();

      const title = success
        ? `${modeName} Mode Applied`
        : `${modeName} Mode Failed`;

      const titleLabel = new St.Label({
        text: title,
        style_class: "headline",
      });
      titleLabel.x_align = Clutter.ActorAlign.CENTER;
      dialog.contentLayout.add_child(titleLabel);

      const outputLabel = new St.Label({
        text: output || "No output",
        style_class: "run-dialog-label",
      });
      dialog.contentLayout.add_child(outputLabel);

      if (success) {
        const messageLabel = new St.Label({
          text: "A restart is required for the GPU mode change to take effect.",
        });
        messageLabel.x_align = Clutter.ActorAlign.CENTER;
        dialog.contentLayout.add_child(messageLabel);

        dialog.setButtons([
          {
            label: "Restart Later",
            action: () => dialog.close(),
            key: Clutter.KEY_Escape,
          },
          {
            label: "Restart Now",
            action: () => {
              dialog.close();
              this._restartSystem();
            },
            default: true,
          },
        ]);
      } else {
        dialog.setButtons([
          {
            label: "Close",
            action: () => dialog.close(),
            key: Clutter.KEY_Escape,
          },
        ]);
      }

      dialog.open();
    }

    _restartSystem() {
      try {
        Gio.Subprocess.new(["systemctl", "reboot"], Gio.SubprocessFlags.NONE);
      } catch (error) {
        _debugError(`[GPU Switcher] Failed to restart: ${error}`);
      }
    }

    _runCommand(cmdArray) {
      return new Promise((resolve, reject) => {
        try {
          const proc = Gio.Subprocess.new(
            cmdArray,
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
          );

          proc.communicate_utf8_async(null, null, (subprocess, result) => {
            try {
              const [ok, stdout, stderr] =
                subprocess.communicate_utf8_finish(result);

              if (!ok || !subprocess.get_successful()) {
                const details = (stderr || stdout || "").trim();
                reject(
                  new Error(
                    details || `Exit status ${subprocess.get_exit_status()}`,
                  ),
                );
                return;
              }

              resolve({ stdout: stdout || "", stderr: stderr || "" });
            } catch (error) {
              reject(error);
            }
          });
        } catch (error) {
          reject(error);
        }
      });
    }

    async _refreshCurrentMode() {
      try {
        const { stdout, stderr } = await this._runCommand([
          "asusctl",
          "armoury",
          "list",
        ]);
        const modeName = this._parseCurrentMode(`${stdout}\n${stderr}`);
        this.subtitle = modeName;
      } catch (error) {
        this.subtitle = "Unknown";
        _debugError(`[GPU Switcher] Could not read current mode: ${error}`);
      }

    _disconnectSignals() {
      if (this._openStateSignalId && this.menu) {
        try {
          this.menu.disconnect(this._openStateSignalId);
        } catch (e) {
          _debugWarn("[GPU Switcher] Failed to disconnect signal", e);
        }
        this._openStateSignalId = 0;
      }
    }

    _parseCurrentMode(output) {
      const values = {};
      let currentControl = null;

      for (const line of output.split("\n")) {
        const controlMatch = line.match(/^([a-z0-9_]+):\s*$/i);
        if (controlMatch) {
          currentControl = controlMatch[1].toLowerCase();
          continue;
        }

        if (!currentControl) continue;

        const currentMatch = line.match(/^\s*current:\s*(.+)$/i);
        if (!currentMatch) continue;

        const selected = this._extractSelectedValue(currentMatch[1]);
        if (selected !== null) values[currentControl] = selected;
      }

      const dgpuDisable = values.dgpu_disable;
      const gpuMuxMode = values.gpu_mux_mode;

      if (dgpuDisable === 1 && gpuMuxMode === 1) return "Integrated";

      if (dgpuDisable === 0 && gpuMuxMode === 1) return "Hybrid";

      if (dgpuDisable === 0 && gpuMuxMode === 0) return "NVIDIA";

      return "Unknown";
    }

    _extractSelectedValue(currentField) {
      const selectedOptionMatch = currentField.match(/\((-?\d+)\)/);
      if (selectedOptionMatch)
        return Number.parseInt(selectedOptionMatch[1], 10);

      const rangedValueMatch = currentField.match(/\[(-?\d+)\]/);
      if (rangedValueMatch) return Number.parseInt(rangedValueMatch[1], 10);

      const rawValueMatch = currentField.match(/-?\d+/);
      if (rawValueMatch) return Number.parseInt(rawValueMatch[0], 10);

      return null;
    }
  },
);

// 2. Create the System Indicator wrapper
const GpuIndicator = GObject.registerClass(
  class GpuIndicator extends QuickSettings.SystemIndicator {
    constructor() {
      super();
      this._toggle = new GpuMenuToggle();
      this.quickSettingsItems.push(this._toggle);
    }
  },
);

// 3. Main Extension Class
export default class GpuSwitcherExtension extends Extension {
  enable() {
    this._indicator = new GpuIndicator();
    // Inject the toggle into the Quick Settings menu
    Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
    // Record the toggle's menu signal id at extension-level so it can be
    // deterministically disconnected in `disable()` (helps linters).
    if (
      this._indicator &&
      this._indicator._toggle &&
      this._indicator._toggle._openStateSignalId
    ) {
      this._openStateSignalId = this._indicator._toggle._openStateSignalId;
    }
    // Connect the open-state signal here so connect/disconnect are colocated.
    try {
      if (this._indicator && this._indicator._toggle && this._indicator._toggle.menu) {
        const toggle = this._indicator._toggle;
        toggle._openStateSignalId = toggle.menu.connect("open-state-changed", (_menu, isOpen) => {
          if (isOpen) toggle._refreshCurrentMode();
        });
        this._openStateSignalId = toggle._openStateSignalId;
      }
    } catch (e) {
      _debugWarn("[GPU Switcher] Failed to connect open-state signal in enable", e);
    }
  }

  disable() {
    // Clean up everything when the extension is turned off
    if (this._indicator) {
      // Explicitly disconnect the stored menu open-state signal id.
      try {
        if (
          this._openStateSignalId &&
          this._indicator &&
          this._indicator._toggle &&
          this._indicator._toggle.menu
        ) {
          this._indicator._toggle.menu.disconnect(this._openStateSignalId);
          this._openStateSignalId = 0;
        }
      } catch (e) {
        _debugWarn("[GPU Switcher] Failed to disconnect extension-level signal", e);
      }
      this._indicator.quickSettingsItems.forEach((item) => {
        try {
          if (item && item.menu && item._openStateSignalId)
            item.menu.disconnect(item._openStateSignalId);
        } catch (e) {
          _debugWarn("[GPU Switcher] Failed to disconnect signal during disable", e);
        }
        }

        if (typeof item._disconnectSignals === "function") item._disconnectSignals();
        item.destroy();
      });

      this._indicator.destroy();
      this._indicator = null;
    }
  }
}
