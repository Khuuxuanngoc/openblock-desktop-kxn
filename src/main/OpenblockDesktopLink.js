import {app} from 'electron';
import path from 'path';
import os from 'os';
import {execFile, spawn} from 'child_process';
import Module from 'module';
import fs from 'fs-extra';

import sudo from 'sudo-prompt';
import ansi from 'ansi-string';
import {productName} from '../../package.json';

import OpenBlockLink from 'openblock-link';
import OpenblockResourceServer from 'openblock-resource';
import {resolveArduinoConfigForFqbn} from './arduinoCoreManager';
import MicroPythonUploader from './micropythonUploader';

/**
 * Locate a bundled subfolder library matching a slash `#include` path (e.g. `MKL-S01/UltraSonicDistanceSensor.h`).
 * @param {Array.<string>} libraryPaths - extension library root directories.
 * @param {string} relHeader - normalized include path containing `/`.
 * @returns {?string} source directory for the top-level subfolder, or null if not found.
 */
const findSubDirLibraryFolder = (libraryPaths, relHeader) => {
    const parts = relHeader.split('/').filter(Boolean);
    if (parts.length < 2) {
        return null;
    }
    const subDir = parts[0];

    for (const libDir of libraryPaths) {
        if (!libDir || !fs.existsSync(libDir)) {
            continue;
        }
        const candidates = [
            {folder: path.join(libDir, subDir), checkFile: path.join(libDir, relHeader)},
            {folder: path.join(libDir, subDir, 'src', subDir), checkFile: path.join(libDir, subDir, 'src', relHeader)},
            {folder: path.join(libDir, '..', 'lib', subDir), checkFile: path.join(libDir, '..', 'lib', relHeader)}
        ];
        for (const candidate of candidates) {
            if (fs.existsSync(candidate.folder) && fs.existsSync(candidate.checkFile)) {
                return candidate.folder;
            }
        }
    }
    return null;
};

/**
 * Copy any slash-included extension sub-libraries into `<sketch>/src/<subDir>` and rewrite their
 * `#include` directives to `"src/<subDir>/..."` so `arduino-cli` discovers and compiles them reliably.
 * @param {string} code - generated `.ino` sketch source.
 * @param {string} codeFolderPath - Arduino CLI sketch folder path.
 * @param {Array.<string>} libraryPaths - extension library root directories.
 * @returns {string} rewritten sketch code ready for `arduino-cli`.
 */
const prepareSketchCodeAndLibs = (code, codeFolderPath, libraryPaths) => {
    if (!codeFolderPath || typeof code !== 'string') {
        return code;
    }

    const sketchSrcDir = path.join(codeFolderPath, 'src');
    fs.removeSync(sketchSrcDir);

    if (!Array.isArray(libraryPaths) || libraryPaths.length === 0) {
        return code;
    }

    const copiedSubDirs = new Set();
    return code.replace(/^(\s*#\s*include\s*)(["<])([^">\r\n]+)[">]/gm, (fullMatch, prefix, quoteChar, rawInc) => {
        const normInc = rawInc.replace(/\\/g, '/').replace(/^\/+/, '');
        if (normInc.indexOf('/') === -1 || normInc.startsWith('src/')) {
            return fullMatch;
        }
        const subDir = normInc.split('/')[0];
        const sourceFolder = findSubDirLibraryFolder(libraryPaths, normInc);
        if (!sourceFolder) {
            return fullMatch;
        }
        if (!copiedSubDirs.has(subDir)) {
            const destFolder = path.join(sketchSrcDir, subDir);
            fs.ensureDirSync(sketchSrcDir);
            fs.copySync(sourceFolder, destFolder, {overwrite: true});
            copiedSubDirs.add(subDir);
        }
        return `${prefix}"src/${normInc}"`;
    });
};

/**
 * Patch `openblock-link`'s `Arduino.prototype.build` so custom extension libraries using subfolder
 * `#include` paths (e.g. mBlock `.mext` `#include "MKL-S01/UltraSonicDistanceSensor.h"`) compile cleanly.
 */
const patchOpenBlockLinkArduinoBuild = () => {
    const cache = Module._cache || {};
    const arduinoModuleKey = Object.keys(cache).find(key =>
        /[\\/]openblock-link[\\/]src[\\/]upload[\\/]arduino\.js$/i.test(key)
    );
    const ArduinoClass = arduinoModuleKey && cache[arduinoModuleKey] && cache[arduinoModuleKey].exports;
    if (!ArduinoClass || !ArduinoClass.prototype || ArduinoClass.prototype.__customExtLibPatched) {
        return;
    }

    ArduinoClass.prototype.__customExtLibPatched = true;
    const origBuild = ArduinoClass.prototype.build;
    const origFlash = ArduinoClass.prototype.flash;

    ArduinoClass.prototype.build = async function (code) {
        const cliPath = this._arduinoCliPath;
        if (cliPath && !fs.existsSync(cliPath) && !fs.existsSync(`${cliPath}.exe`)) {
            const msg = `Missing arduino-cli at "${cliPath}". ` +
                'Run "npm run fetch:tools" or copy the tools folder into the app root.';
            if (typeof this._sendstd === 'function') {
                this._sendstd(`\r\n${msg}\r\n`);
            }
            return Promise.reject(new Error(msg));
        }
        const flattenLibStrings = (raw, out = []) => {
            if (typeof raw === 'string') {
                const clean = raw.trim();
                if (clean && !out.includes(clean)) {
                    out.push(clean);
                }
            } else if (Array.isArray(raw)) {
                raw.forEach(item => flattenLibStrings(item, out));
            }
            return out;
        };
        const libs = flattenLibStrings(this._config && this._config.library);
        if (this._config && Array.isArray(this._config.library)) {
            this._config.library = libs;
        }
        const preparedCode = prepareSketchCodeAndLibs(code, this._codeFolderPath, libs);
        const prevConfig = this._configFilePath;
        const effectiveConfig = resolveArduinoConfigForFqbn(
            this._config && this._config.fqbn,
            prevConfig,
            this._arduinoPath
        );
        this._configFilePath = effectiveConfig;
        try {
            return await origBuild.call(this, preparedCode);
        } finally {
            this._configFilePath = prevConfig;
        }
    };

    if (typeof origFlash === 'function') {
        ArduinoClass.prototype.flash = async function (firmwarePath = null) {
            const prevConfig = this._configFilePath;
            const effectiveConfig = resolveArduinoConfigForFqbn(
                this._config && this._config.fqbn,
                prevConfig,
                this._arduinoPath
            );
            this._configFilePath = effectiveConfig;
            try {
                return await origFlash.call(this, firmwarePath);
            } finally {
                this._configFilePath = prevConfig;
            }
        };
    }
};

patchOpenBlockLinkArduinoBuild();

const activeSerialSessions = new Set();

const patchOpenBlockLinkSerialSessions = () => {
    const cache = Module._cache || {};
    const serialModuleKey = Object.keys(cache).find(key =>
        /[\\/]openblock-link[\\/]src[\\/]session[\\/]serialport\.js$/i.test(key)
    );
    const SerialSessionClass = serialModuleKey && cache[serialModuleKey] && cache[serialModuleKey].exports;
    if (!SerialSessionClass || !SerialSessionClass.prototype || SerialSessionClass.prototype.__mkeSessionTracked) {
        return;
    }

    SerialSessionClass.prototype.__mkeSessionTracked = true;
    const origConnect = SerialSessionClass.prototype.connect;
    const origDisconnect = SerialSessionClass.prototype.disconnect;
    const origDispose = SerialSessionClass.prototype.dispose;
    const origUpload = SerialSessionClass.prototype.upload;
    const origUploadFirmware = SerialSessionClass.prototype.uploadFirmware;

    SerialSessionClass.prototype.connect = async function (...args) {
        const res = await origConnect.apply(this, args);
        if (this.peripheral && this.peripheral.isOpen) {
            activeSerialSessions.add(this);
        }
        return res;
    };

    SerialSessionClass.prototype.disconnect = function (...args) {
        activeSerialSessions.delete(this);
        return origDisconnect.apply(this, args);
    };

    SerialSessionClass.prototype.dispose = function (...args) {
        activeSerialSessions.delete(this);
        return origDispose.apply(this, args);
    };

    SerialSessionClass.prototype.upload = async function (params = {}) {
        const config = (params && params.config) || {};
        if (String(config.type || '').toLowerCase() !== 'micropython') {
            return origUpload.call(this, params);
        }

        const {message = '', encoding = 'base64'} = params;
        const code = Buffer.from(message, encoding).toString('utf8');
        const configuredBaud = (
            this.peripheralParams &&
            this.peripheralParams.peripheralConfig &&
            this.peripheralParams.peripheralConfig.config &&
            this.peripheralParams.peripheralConfig.config.baudRate
        ) || 115200;

        this.tool = new MicroPythonUploader(
            this.peripheral.path,
            config,
            this.userDataPath,
            this.toolsPath,
            this.sendstd.bind(this),
            this.sendRemoteRequest.bind(this)
        );

        try {
            this.sendRemoteRequest('setUploadAbortEnabled', true);
            this.sendstd(`${ansi.clear}Disconnect serial port\n`);
            await this.disconnect();
            const exitCode = await this.tool.flash(code);
            await this.connect(this.peripheralParams, true);
            await this.updateBaudrate({baudRate: 115200});
            this.sendstd(`${ansi.clear}Soft-resetting device to run main.py...\n`);
            await this.write({message: '04', encoding: 'hex'});
            if (configuredBaud !== 115200) {
                await this.updateBaudrate({baudRate: configuredBaud});
            }
            this.sendRemoteRequest('uploadSuccess', {aborted: exitCode === 'Aborted'});
        } catch (err) {
            this.sendRemoteRequest('uploadError', {
                message: ansi.red + err.message
            });
            this.sendRemoteRequest('peripheralUnplug', null);
        } finally {
            this.tool = null;
        }
    };

    SerialSessionClass.prototype.uploadFirmware = async function (params = {}) {
        if (String((params && params.type) || '').toLowerCase() !== 'micropython') {
            return origUploadFirmware.call(this, params);
        }

        this.tool = new MicroPythonUploader(
            this.peripheral.path,
            params,
            this.userDataPath,
            this.toolsPath,
            this.sendstd.bind(this),
            this.sendRemoteRequest.bind(this)
        );

        try {
            this.sendRemoteRequest('setUploadAbortEnabled', true);
            this.sendstd(`${ansi.clear}Disconnect serial port\n`);
            await this.disconnect();
            this.sendstd(`${ansi.clear}Disconnected successfully, flashing MicroPython firmware...\n`);
            const exitCode = await this.tool.flashFirmware();
            await new Promise(resolve => setTimeout(resolve, 600));
            try {
                await this.connect(this.peripheralParams, true);
            } catch (reconnectErr) {
                this.sendstd(`${ansi.yellow_dark}Reconnect skipped (${reconnectErr.message}). Please reconnect COM port if needed.\n`); // eslint-disable-line max-len
            }
            this.sendRemoteRequest('uploadSuccess', {aborted: exitCode === 'Aborted'});
        } catch (err) {
            this.sendRemoteRequest('uploadError', {
                message: ansi.red + err.message
            });
        } finally {
            this.tool = null;
        }
    };
};

patchOpenBlockLinkSerialSessions();

class OpenblockDesktopLink {
    constructor () {
        this._resourceServer = null;

        this.appPath = app.getAppPath();
        if (this.appPath.search(/app/g) !== -1) {
            // Normal app
            this.appPath = path.join(this.appPath, '../../');
        } else if (this.appPath.search(/main/g) !== -1) { // eslint-disable-line no-negated-condition
            // Start by start script in debug mode.
            this.appPath = path.join(this.appPath, '../../');
        } else {
            // App in dir mode
            this.appPath = path.join(this.appPath, '../');
        }

        const userDataPath = app.getPath(
            'userData'
        );
        this.dataPath = path.join(userDataPath, 'Data');

        const cacheResourcesPath = path.join(this.dataPath, 'external-resources');
        if (!fs.existsSync(cacheResourcesPath)) {
            fs.mkdirSync(cacheResourcesPath, {recursive: true});
        }

        this._link = new OpenBlockLink(this.dataPath, path.join(this.appPath, 'tools'));
        this._resourceServer = new OpenblockResourceServer(cacheResourcesPath,
            path.join(this.appPath, 'external-resources'),
            app.getLocaleCountryCode());
    }

    get resourceServer () {
        return this._resourceServer;
    }

    /**
     * List serial port paths currently held open by active MKEBlock Link sessions.
     * @returns {Array.<string>} open serial port paths.
     */
    getConnectedPorts () {
        const ports = [];
        activeSerialSessions.forEach(session => {
            if (session && session.peripheral && session.peripheral.isOpen && session.peripheral.path) {
                ports.push(session.peripheral.path);
            }
        });
        return ports;
    }

    /**
     * Disconnect and release an open serial port held by MKEBlock Link so external tools (e.g. `esptool`)
     * can access the port without Access Denied errors.
     * @param {?string} [targetPort] - optional port path to match; releases first open session if omitted.
     * @returns {Promise<?string>} released port path or null if none matched.
     */
    async releasePort (targetPort = null) {
        const cleanTarget = targetPort ? String(targetPort).trim()
            .toLowerCase() : '';
        for (const session of Array.from(activeSerialSessions)) {
            const pPath = session && session.peripheral && session.peripheral.path;
            if (!pPath || !session.peripheral.isOpen) {
                continue;
            }
            if (!cleanTarget || pPath.toLowerCase() === cleanTarget) {
                try {
                    await session.disconnect();
                    if (typeof session.sendRemoteRequest === 'function') {
                        session.sendRemoteRequest('peripheralUnplug', null);
                    }
                } catch (err) {
                    // Best-effort close before external flash.
                }
                return pPath;
            }
        }
        return null;
    }

    installDriver (callback = null) {
        const driverPath = path.join(this.appPath, 'drivers');
        if ((os.platform() === 'win32') && (os.arch() === 'x64')) {
            execFile('install_x64.bat', [], {cwd: driverPath});
        } else if ((os.platform() === 'win32') && (os.arch() === 'ia32')) {
            execFile('install_x86.bat', [], {cwd: driverPath});
        } else if ((os.platform() === 'darwin')) {
            spawn('sh', ['install.sh'], {shell: true, cwd: driverPath});
        } else if ((os.platform() === 'linux')) {
            sudo.exec(`sh ${path.join(driverPath, 'linux_setup.sh')} yang`, {name: productName},
                error => {
                    if (error) throw error;
                    if (callback) {
                        callback();
                    }
                }
            );
        }
    }

    clearCache (reboot = true) {
        if (fs.existsSync(this.dataPath)) {
            fs.rmSync(this.dataPath, {recursive: true, force: true});
        }
        if (reboot){
            app.relaunch();
            app.exit();
        }
    }

    start () {
        this._link.listen();

        // start resource server
        this._resourceServer.listen();
    }
}

export {prepareSketchCodeAndLibs};
export default OpenblockDesktopLink;
