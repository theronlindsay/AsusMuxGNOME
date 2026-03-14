import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

// 1. Create the Menu Toggle
const GpuMenuToggle = GObject.registerClass(
class GpuMenuToggle extends QuickSettings.QuickMenuToggle {
    constructor() {
        super({
            title: 'GPU Mode',
            subtitle: 'Detecting...',
            iconName: 'video-display-symbolic', 
            toggleMode: false, // False makes the whole button open the dropdown
        });

        this._addGpuMode(
            'Integrated',
            ['pkexec', 'sh', '-c', 'asusctl armoury set dgpu_disable 1 && asusctl armoury set gpu_mux_mode 1']
        );
        this._addGpuMode(
            'Hybrid',
            ['pkexec', 'sh', '-c', 'asusctl armoury set dgpu_disable 0 && asusctl armoury set gpu_mux_mode 1']
        );
        this._addGpuMode(
            'Dedicated',
            ['pkexec', 'sh', '-c', 'asusctl armoury set dgpu_disable 0 && asusctl armoury set gpu_mux_mode 0']
        );

        this.menu.connect('open-state-changed', (_menu, isOpen) => {
            if (isOpen)
                this._refreshCurrentMode();
        });

        this._refreshCurrentMode();
    }

    _addGpuMode(modeName, cmdArray) {
        const item = new PopupMenu.PopupMenuItem(modeName);
        item.connect('activate', async () => {
            this.subtitle = `Applying ${modeName}...`;

            try {
                await this._runCommand(cmdArray);
                await this._refreshCurrentMode();
            } catch (error) {
                this.subtitle = 'Mode apply failed';
                console.error(`[GPU Switcher] Failed to set mode ${modeName}: ${error}`);
            }
        });
        this.menu.addMenuItem(item);
    }

    _runCommand(cmdArray) {
        return new Promise((resolve, reject) => {
            try {
                const proc = Gio.Subprocess.new(
                    cmdArray,
                    Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
                );

                proc.communicate_utf8_async(null, null, (subprocess, result) => {
                    try {
                        const [ok, stdout, stderr] = subprocess.communicate_utf8_finish(result);

                        if (!ok || !subprocess.get_successful()) {
                            const details = (stderr || stdout || '').trim();
                            reject(new Error(details || `Exit status ${subprocess.get_exit_status()}`));
                            return;
                        }

                        resolve({stdout: stdout || '', stderr: stderr || ''});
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
            const {stdout, stderr} = await this._runCommand(['asusctl', 'armoury', 'list']);
            const modeName = this._parseCurrentMode(`${stdout}\n${stderr}`);
            this.subtitle = modeName;
        } catch (error) {
            this.subtitle = 'Unknown';
            console.error(`[GPU Switcher] Could not read current mode: ${error}`);
        }
    }

    _parseCurrentMode(output) {
        const values = {};
        let currentControl = null;

        for (const line of output.split('\n')) {
            const controlMatch = line.match(/^([a-z0-9_]+):\s*$/i);
            if (controlMatch) {
                currentControl = controlMatch[1].toLowerCase();
                continue;
            }

            if (!currentControl)
                continue;

            const currentMatch = line.match(/^\s*current:\s*(.+)$/i);
            if (!currentMatch)
                continue;

            const selected = this._extractSelectedValue(currentMatch[1]);
            if (selected !== null)
                values[currentControl] = selected;
        }

        const dgpuDisable = values.dgpu_disable;
        const gpuMuxMode = values.gpu_mux_mode;

        if (dgpuDisable === 1 && gpuMuxMode === 1)
            return 'Integrated';

        if (dgpuDisable === 0 && gpuMuxMode === 1)
            return 'Hybrid';

        if (dgpuDisable === 0 && gpuMuxMode === 0)
            return 'Dedicated';

        return 'Unknown';
    }

    _extractSelectedValue(currentField) {
        const selectedOptionMatch = currentField.match(/\((-?\d+)\)/);
        if (selectedOptionMatch)
            return Number.parseInt(selectedOptionMatch[1], 10);

        const rangedValueMatch = currentField.match(/\[(-?\d+)\]/);
        if (rangedValueMatch)
            return Number.parseInt(rangedValueMatch[1], 10);

        const rawValueMatch = currentField.match(/-?\d+/);
        if (rawValueMatch)
            return Number.parseInt(rawValueMatch[0], 10);

        return null;
    }
});

// 2. Create the System Indicator wrapper
const GpuIndicator = GObject.registerClass(
class GpuIndicator extends QuickSettings.SystemIndicator {
    constructor() {
        super();
        this._toggle = new GpuMenuToggle();
        this.quickSettingsItems.push(this._toggle);
    }
});

// 3. Main Extension Class
export default class GpuSwitcherExtension extends Extension {
    enable() {
        this._indicator = new GpuIndicator();
        // Inject the toggle into the Quick Settings menu
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
    }

    disable() {
        // Clean up everything when the extension is turned off
        this._indicator.quickSettingsItems.forEach(item => item.destroy());
        this._indicator.destroy();
        this._indicator = null;
    }
}
