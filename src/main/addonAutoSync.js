import {app} from 'electron';
import {spawn} from 'child_process';
import fs from 'fs';
import path from 'path';

import {
    importLocalAddonFile,
    syncAddonSilent
} from './addonManager';

const OTA_INITIAL_DELAY_MS = 2500;
const OTA_INTERVAL_MS = 60 * 60 * 1000;
const DEV_WATCH_DEBOUNCE_MS = 350;

const resolveAppProjectRoot = () => {
    const appPath = app && typeof app.getAppPath === 'function' ? app.getAppPath() : process.cwd();
    if (/app/i.test(appPath)) {
        return path.join(appPath, '../../');
    }
    if (/main/i.test(appPath)) {
        return path.join(appPath, '../../');
    }
    return path.join(appPath, '../');
};

/**
 * Start silent GitHub OTA sync (production + dev) and live dev watcher on `Make_myBlock/myBlockAddon-src/src`
 * when running in unpackaged dev mode (`npm start`), pushing live updates directly via `addons:hot-updated`.
 * @param {object} params - `{storage, appVersion, isDevelopment, getMainWindow}`.
 * @returns {Function} cleanup function cancelling timers and watchers.
 */
const startAddonAutoSync = ({storage, appVersion, isDevelopment, getMainWindow}) => {
    let disposed = false;
    let remoteSyncPromise = null;
    let isDevBuilding = false;
    let pendingDevRebuild = false;
    let devDebounceTimer = null;
    let devWatcher = null;
    let initialTimer = null;
    let pollTimer = null;

    const pushHotUpdateToRenderer = payload => {
        if (disposed || !payload || !payload.code) {
            return;
        }
        const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
        if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
            win.webContents.send('addons:hot-updated', payload);
        }
    };

    const runSilentRemoteSync = ({applyLive = false} = {}) => {
        if (disposed) {
            return Promise.resolve(null);
        }
        if (remoteSyncPromise) {
            return remoteSyncPromise;
        }
        remoteSyncPromise = syncAddonSilent(storage, appVersion, {
            preferGitHubApi: false,
            stageOnly: !applyLive
        })
            .then(res => {
                // On startup check (applyLive: true) apply immediately; on periodic 60m checks stage safely
                // in userData/addons/active for next launch so students mid-lesson never suffer UI flicker.
                if (applyLive && res && res.ok && res.updated && res.code) {
                    pushHotUpdateToRenderer({
                        manifest: res.manifest,
                        code: res.code,
                        source: 'ota-sync'
                    });
                }
                return res;
            })
            .catch(err => ({ok: false, updated: false, error: err.message}))
            .finally(() => {
                remoteSyncPromise = null;
            });
        return remoteSyncPromise;
    };

    initialTimer = setTimeout(() => runSilentRemoteSync({applyLive: true}), OTA_INITIAL_DELAY_MS);
    pollTimer = setInterval(() => runSilentRemoteSync({applyLive: false}), OTA_INTERVAL_MS);

    const projectRoot = resolveAppProjectRoot();
    const buildScript = path.join(projectRoot, 'scripts', 'build-addon-bundle.js');
    const privateSrcDir = path.join(projectRoot, 'Make_myBlock', 'myBlockAddon-src', 'src');
    const privateEntry = path.join(privateSrcDir, 'index.js');
    const devOutDir = path.join(projectRoot, 'dist-addon');

    const runDevRebuild = () => {
        if (disposed) {
            return;
        }
        if (isDevBuilding) {
            pendingDevRebuild = true;
            return;
        }
        if (!fs.existsSync(buildScript) || !fs.existsSync(privateEntry)) {
            return;
        }

        isDevBuilding = true;
        pendingDevRebuild = false;

        const devVersion = `1.99.0-dev.${Math.floor(Date.now() / 1000).toString(16)}`;
        const child = spawn(process.execPath, [
            buildScript,
            `--entry=${privateEntry}`,
            `--outDir=${devOutDir}`,
            `--version=${devVersion}`,
            '--notes=Dev live auto-reload'
        ], {
            cwd: projectRoot,
            shell: false,
            windowsHide: true,
            env: Object.assign({}, process.env, {ELECTRON_RUN_AS_NODE: '1'})
        });

        child.on('exit', async code => {
            isDevBuilding = false;
            if (!disposed && code === 0) {
                const manifestPath = path.join(devOutDir, 'addon-manifest.json');
                const imp = await importLocalAddonFile(manifestPath, storage, appVersion);
                if (imp && imp.ok && imp.code) {
                    pushHotUpdateToRenderer({
                        manifest: imp.manifest,
                        code: imp.code,
                        source: 'dev-watch'
                    });
                }
            }
            if (!disposed && pendingDevRebuild) {
                runDevRebuild();
            }
        });

        child.on('error', () => {
            isDevBuilding = false;
        });
    };

    if (isDevelopment && !app.isPackaged && fs.existsSync(privateSrcDir)) {
        try {
            devWatcher = fs.watch(privateSrcDir, {recursive: true}, (eventType, filename) => {
                if (disposed) {
                    return;
                }
                const rel = String(filename || '').replace(/\\/g, '/');
                if (rel.startsWith('.git') || (rel && !/\.(js|jsx|css|json)$/i.test(rel))) {
                    return;
                }
                clearTimeout(devDebounceTimer);
                devDebounceTimer = setTimeout(runDevRebuild, DEV_WATCH_DEBOUNCE_MS);
            });
        } catch (err) {
            devWatcher = null;
        }
    }

    return () => {
        disposed = true;
        clearTimeout(initialTimer);
        clearInterval(pollTimer);
        clearTimeout(devDebounceTimer);
        if (devWatcher) {
            try {
                devWatcher.close();
            } catch (err) {
                // Ignore watcher close error.
            }
            devWatcher = null;
        }
    };
};

export {startAddonAutoSync};
