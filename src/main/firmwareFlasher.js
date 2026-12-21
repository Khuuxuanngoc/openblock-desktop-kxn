import {app} from 'electron';
import {spawn} from 'child_process';
import crypto from 'crypto';
import fs from 'fs-extra';
import path from 'path';
import {SerialPort} from 'serialport';

import {
    normalizeGitHubFileUrl,
    requestFreshBuffer
} from './githubRegistryClient';

const ALLOWED_CHIPS = new Set([
    'auto', 'esp32', 'esp32s2', 'esp32s3', 'esp32c2', 'esp32c3', 'esp32c6', 'esp32h2', 'esp8266'
]);
const ALLOWED_BEFORE = new Set(['default_reset', 'usb_reset', 'no_reset', 'no_reset_no_sync']);
const ALLOWED_AFTER = new Set(['hard_reset', 'soft_reset', 'no_reset', 'no_reset_stub']);
const ALLOWED_FLASH_MODES = new Set(['keep', 'qio', 'qout', 'dio', 'dout']);
const ALLOWED_FLASH_FREQS = new Set(['keep', '80m', '60m', '40m', '26m', '20m']);
const ALLOWED_FLASH_SIZES = new Set([
    'detect', 'keep', '256KB', '512KB', '1MB', '2MB', '4MB', '8MB', '16MB', '32MB', '64MB'
]);
const HEX_ADDR_PATTERN = /^0x[0-9a-fA-F]{1,8}$/;
const PORT_PATTERN = /^[a-zA-Z0-9._:/\\-]+$/;

let activeFlashChild = null;
let activeFlashAborted = false;

const resolveAppRootPath = () => {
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
 * Resolve bundled Python executable and firmware cache paths for MicroPython flashing.
 * @param {object} [options] - optional path overrides (`{userDataPath, toolsPath}`).
 * @returns {object} resolved `{userDataPath, toolsPath, pythonDir, pythonBin, cacheDir}`.
 */
const getFirmwareFlasherPaths = (options = {}) => {
    const userDataPath = options.userDataPath ||
        (app && typeof app.getPath === 'function' ? app.getPath('userData') : process.cwd());
    const toolsPath = options.toolsPath || path.join(resolveAppRootPath(), 'tools');
    const pythonDir = path.join(toolsPath, 'Python');

    let pythonBin;
    if (process.platform === 'darwin') {
        pythonBin = path.join(pythonDir, 'python3');
    } else if (process.platform === 'linux') {
        pythonBin = path.join(pythonDir, 'bin', 'python3');
    } else {
        pythonBin = path.join(pythonDir, 'python.exe');
    }

    const cacheDir = path.join(userDataPath, 'firmware-cache');
    return {
        userDataPath,
        toolsPath,
        pythonDir,
        pythonBin,
        cacheDir
    };
};

const defaultAddressForChip = chip => {
    if (chip === 'esp32') {
        return '0x1000';
    }
    return '0x0';
};

const sanitizeFilename = (rawName, fallback = 'firmware.bin') => {
    const base = path.basename(String(rawName || '').trim())
        .replace(/[^a-zA-Z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return base || fallback;
};

/**
 * List available serial ports detected on the host machine.
 * @returns {Promise<Array.<object>>} serial port descriptors.
 */
const listSerialPorts = async () => {
    const ports = await SerialPort.list();
    return (Array.isArray(ports) ? ports : []).map(item => ({
        path: item.path,
        manufacturer: item.manufacturer || '',
        serialNumber: item.serialNumber || '',
        pnpId: item.pnpId || '',
        vendorId: item.vendorId ? String(item.vendorId).toUpperCase() : '',
        productId: item.productId ? String(item.productId).toUpperCase() : '',
        friendlyName: item.friendlyName || item.path
    }));
};

/**
 * Download and cache a `.bin` firmware image locally under `userData/firmware-cache`.
 * Falls back cleanly to any already-cached copy when offline.
 * @param {object} options - `{url, fileName, forceDownload, cacheDir}`.
 * @returns {Promise<object>} `{ok, cached, filePath, size, url, offlineFallback}`.
 */
const downloadFirmwareToCache = async (options = {}) => {
    const rawUrl = String(options.url || '').trim();
    if (!rawUrl) {
        throw new Error('Firmware URL is required.');
    }
    const normalizedUrl = normalizeGitHubFileUrl(rawUrl);
    const paths = getFirmwareFlasherPaths(options);
    const cacheDir = options.cacheDir || paths.cacheDir;
    await fs.ensureDir(cacheDir);

    const urlTail = normalizedUrl.split('?')[0].split('/').pop() || 'firmware.bin';
    const cleanName = sanitizeFilename(options.fileName || urlTail, 'firmware.bin');
    const urlHash = crypto.createHash('sha256').update(normalizedUrl)
        .digest('hex')
        .slice(0, 12);
    const targetPath = path.join(cacheDir, `${urlHash}-${cleanName}`);
    const existsCached = await fs.pathExists(targetPath);

    if (existsCached && !options.forceDownload) {
        const stat = await fs.stat(targetPath);
        if (stat.size > 0) {
            return {
                ok: true,
                cached: true,
                offlineFallback: false,
                filePath: targetPath,
                size: stat.size,
                url: normalizedUrl
            };
        }
    }

    try {
        const res = await requestFreshBuffer(normalizedUrl, {
            timeoutMs: Number(options.timeoutMs) || 120000,
            maxBytes: 32 * 1024 * 1024
        });
        if (!res || res.statusCode < 200 || res.statusCode >= 300) {
            throw new Error(`HTTP ${res ? res.statusCode : 0} while downloading firmware from ${normalizedUrl}`);
        }
        const buf = res.buffer;
        if (!buf || buf.length === 0) {
            throw new Error('Downloaded firmware file is empty.');
        }
        const headText = buf.slice(0, 128).toString('utf8')
            .trim()
            .toLowerCase();
        if (headText.startsWith('<!doctype html') || headText.startsWith('<html')) {
            throw new Error('Firmware URL returned an HTML page instead of a binary image.');
        }

        const tempPath = `${targetPath}.tmp-${Date.now()}`;
        await fs.writeFile(tempPath, buf);
        await fs.move(tempPath, targetPath, {overwrite: true});

        return {
            ok: true,
            cached: false,
            offlineFallback: false,
            filePath: targetPath,
            size: buf.length,
            url: res.finalUrl || normalizedUrl
        };
    } catch (err) {
        if (existsCached) {
            const stat = await fs.stat(targetPath);
            if (stat.size > 0) {
                return {
                    ok: true,
                    cached: true,
                    offlineFallback: true,
                    filePath: targetPath,
                    size: stat.size,
                    url: normalizedUrl
                };
            }
        }
        throw err;
    }
};

const runEsptoolCommand = (pythonBin, args, onProgress) => new Promise((resolve, reject) => {
    const child = spawn(pythonBin, args, {
        windowsHide: true,
        env: Object.assign({}, process.env, {
            PYTHONUNBUFFERED: '1'
        })
    });
    activeFlashChild = child;

    let stdoutAll = '';
    let stderrAll = '';

    const handleChunk = (chunk, streamName) => {
        const text = chunk.toString('utf8');
        if (streamName === 'stderr') {
            stderrAll += text;
        } else {
            stdoutAll += text;
        }
        if (typeof onProgress === 'function') {
            const lines = text.split(/\r?\n|\r/).filter(Boolean);
            lines.forEach(line => {
                const pctMatch = line.match(/\((\d+)\s*%\)/);
                onProgress({
                    stage: 'flash',
                    stream: streamName,
                    line,
                    percent: pctMatch ? Number(pctMatch[1]) : null
                });
            });
        }
    };

    child.stdout.on('data', chunk => handleChunk(chunk, 'stdout'));
    child.stderr.on('data', chunk => handleChunk(chunk, 'stderr'));

    child.on('error', err => {
        if (activeFlashChild === child) {
            activeFlashChild = null;
        }
        reject(err);
    });

    child.on('close', exitCode => {
        if (activeFlashChild === child) {
            activeFlashChild = null;
        }
        if (activeFlashAborted || exitCode === null) {
            resolve({
                ok: false,
                aborted: true,
                exitCode,
                stdout: stdoutAll,
                stderr: stderrAll
            });
            return;
        }
        if (exitCode !== 0) {
            const tailErr = (stderrAll || stdoutAll || '').trim()
                .split(/\r?\n/)
                .slice(-6)
                .join('\n');
            reject(new Error(tailErr || `esptool exited with code ${exitCode}`));
            return;
        }
        resolve({
            ok: true,
            aborted: false,
            exitCode,
            stdout: stdoutAll,
            stderr: stderrAll
        });
    });
});

/**
 * Download (if URL provided) and flash a MicroPython `.bin` firmware onto an ESP32/ESP32-S3/ESP8266 board
 * using the bundled Python + `esptool` runtime, releasing any open MKEBlock Serial session first.
 * @param {object} options - flash descriptor (`{url, filePath, address, files, chip, baud, port, eraseFlash, ...}`).
 * @param {?object} desktopLink - `OpenblockDesktopLink` instance for port discovery & release.
 * @param {?Function} onProgress - progress callback `({stage, message, line, percent})`.
 * @returns {Promise<object>} flash result `{ok, aborted, port, chip, releasedPort, cachedPaths, stdout, error}`.
 */
const flashMicroPythonFirmware = async (options = {}, desktopLink = null, onProgress = null) => {
    if (activeFlashChild) {
        throw new Error('A firmware flash operation is already in progress.');
    }
    activeFlashAborted = false;

    const emitProgress = payload => {
        if (typeof onProgress === 'function') {
            try {
                onProgress(payload);
            } catch (err) {
                // Ignore progress listener errors.
            }
        }
    };

    const paths = getFirmwareFlasherPaths(options);
    if (!(await fs.pathExists(paths.pythonBin))) {
        throw new Error(`Missing bundled Python binary at "${paths.pythonBin}".`);
    }

    const chip = String(options.chip || 'auto').trim()
        .toLowerCase();
    if (!ALLOWED_CHIPS.has(chip)) {
        throw new Error(`Unsupported chip "${chip}".`);
    }

    const baud = String(options.baud || options.baudRate || '460800').trim();
    if (!/^\d{4,7}$/.test(baud)) {
        throw new Error(`Invalid baudrate "${baud}".`);
    }

    // Resolve target COM/tty port
    let targetPort = options.port ? String(options.port).trim() : '';
    if (!targetPort && desktopLink && typeof desktopLink.getConnectedPorts === 'function') {
        const connected = desktopLink.getConnectedPorts();
        if (connected.length > 0) {
            targetPort = connected[0];
        }
    }
    if (!targetPort) {
        const available = await listSerialPorts();
        const usbPorts = available.filter(p => p.vendorId || p.productId);
        const candidates = usbPorts.length > 0 ? usbPorts : available;
        if (candidates.length === 1) {
            targetPort = candidates[0].path;
        } else if (candidates.length === 0) {
            throw new Error('No serial port detected. Please connect the board via USB.');
        } else {
            throw new Error(
                `Multiple serial ports found (${candidates.map(p => p.path).join(', ')}). ` +
                'Connect to the board first or pass an explicit "port".'
            );
        }
    }
    if (!PORT_PATTERN.test(targetPort)) {
        throw new Error(`Invalid serial port "${targetPort}".`);
    }

    // Resolve one or more binary segments
    const rawFiles = Array.isArray(options.files) && options.files.length > 0 ?
        options.files :
        [{
            address: options.address || defaultAddressForChip(chip),
            url: options.url || '',
            filePath: options.filePath || ''
        }];

    const resolvedSegments = [];
    const cachedPaths = [];

    for (let i = 0; i < rawFiles.length; i++) {
        const entry = rawFiles[i] || {};
        const addr = String(entry.address || defaultAddressForChip(chip)).trim();
        if (!HEX_ADDR_PATTERN.test(addr)) {
            throw new Error(`Invalid flash offset address "${addr}". Expected hex like 0x0 or 0x1000.`);
        }
        let localBinPath = entry.filePath ? String(entry.filePath).trim() : '';
        if (entry.url) {
            emitProgress({
                stage: 'download',
                line: `Downloading firmware (${entry.url})...`,
                percent: 0
            });
            const dl = await downloadFirmwareToCache({
                url: entry.url,
                fileName: entry.fileName || options.fileName,
                forceDownload: Boolean(options.forceDownload),
                userDataPath: options.userDataPath,
                toolsPath: options.toolsPath,
                cacheDir: options.cacheDir
            });
            localBinPath = dl.filePath;
            cachedPaths.push(localBinPath);
            emitProgress({
                stage: 'download',
                line: dl.cached ?
                    `Using cached firmware: ${path.basename(localBinPath)} (${dl.size} bytes)` :
                    `Downloaded firmware: ${path.basename(localBinPath)} (${dl.size} bytes)`,
                percent: 100
            });
        }
        if (!localBinPath || !(await fs.pathExists(localBinPath))) {
            throw new Error(`Firmware binary not found at "${localBinPath || '(empty)'}".`);
        }
        resolvedSegments.push({address: addr, filePath: localBinPath});
    }

    // Release active MKEBlock Link serial session on this port so esptool can open it cleanly
    let releasedPort = null;
    if (options.releaseActivePort !== false && desktopLink && typeof desktopLink.releasePort === 'function') {
        emitProgress({
            stage: 'disconnect',
            line: `Releasing active serial port ${targetPort}...`,
            percent: null
        });
        releasedPort = await desktopLink.releasePort(targetPort);
    }

    const baseArgs = ['-m', 'esptool'];
    if (chip !== 'auto') {
        baseArgs.push('--chip', chip);
    }
    baseArgs.push('--port', targetPort, '--baud', baud);

    if (options.before && ALLOWED_BEFORE.has(String(options.before))) {
        baseArgs.push('--before', String(options.before));
    }
    const afterMode = options.after ? String(options.after) : 'hard_reset';
    if (ALLOWED_AFTER.has(afterMode)) {
        baseArgs.push('--after', afterMode);
    }

    let combinedStdout = '';
    if (options.eraseFlash) {
        emitProgress({
            stage: 'erase',
            line: `Erasing flash on ${targetPort} (${chip})...`,
            percent: null
        });
        const eraseRes = await runEsptoolCommand(paths.pythonBin, baseArgs.concat(['erase_flash']), emitProgress);
        combinedStdout += eraseRes.stdout || '';
        if (eraseRes.aborted) {
            return {
                ok: false,
                aborted: true,
                port: targetPort,
                chip,
                releasedPort,
                cachedPaths,
                stdout: combinedStdout
            };
        }
    }

    const writeArgs = baseArgs.concat(['write_flash']);
    if (options.flashMode && ALLOWED_FLASH_MODES.has(String(options.flashMode))) {
        writeArgs.push('--flash_mode', String(options.flashMode));
    }
    if (options.flashFreq && ALLOWED_FLASH_FREQS.has(String(options.flashFreq))) {
        writeArgs.push('--flash_freq', String(options.flashFreq));
    }
    if (options.flashSize && ALLOWED_FLASH_SIZES.has(String(options.flashSize))) {
        writeArgs.push('--flash_size', String(options.flashSize));
    }
    if (options.compress !== false) {
        writeArgs.push('-z');
    }
    if (options.verify === true) {
        writeArgs.push('--verify');
    }
    resolvedSegments.forEach(seg => {
        writeArgs.push(seg.address, seg.filePath);
    });

    emitProgress({
        stage: 'flash',
        line: `Flashing ${resolvedSegments.length} binary image(s) to ${targetPort} @ ${baud} baud...`,
        percent: 0
    });
    const flashRes = await runEsptoolCommand(paths.pythonBin, writeArgs, emitProgress);
    combinedStdout += flashRes.stdout || '';

    emitProgress({
        stage: flashRes.ok ? 'done' : 'aborted',
        line: flashRes.ok ? 'MicroPython firmware flashed successfully.' : 'Firmware flash aborted.',
        percent: flashRes.ok ? 100 : null
    });

    return {
        ok: Boolean(flashRes.ok),
        aborted: Boolean(flashRes.aborted),
        port: targetPort,
        chip,
        releasedPort,
        cachedPaths,
        stdout: combinedStdout,
        stderr: flashRes.stderr || ''
    };
};

/**
 * Abort an active `esptool` firmware flash process if running.
 * @returns {boolean} true if a running process was signaled to terminate.
 */
const abortFirmwareFlash = () => {
    if (!activeFlashChild) {
        return false;
    }
    activeFlashAborted = true;
    try {
        activeFlashChild.kill();
    } catch (err) {
        return false;
    }
    return true;
};

export {
    abortFirmwareFlash,
    downloadFirmwareToCache,
    flashMicroPythonFirmware,
    getFirmwareFlasherPaths,
    listSerialPorts
};
