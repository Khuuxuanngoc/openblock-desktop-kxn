import {spawn} from 'child_process';
import fs from 'fs-extra';
import path from 'path';
import ansi from 'ansi-string';

import {
    abortFirmwareFlash,
    flashMicroPythonFirmware,
    getFirmwareFlasherPaths
} from './firmwareFlasher';

const ABORT_CHECK_MS = 100;

const collectPythonFiles = (rootDir, baseDir = rootDir, out = []) => {
    if (!rootDir || !fs.existsSync(rootDir)) {
        return out;
    }
    const entries = fs.readdirSync(rootDir, {withFileTypes: true});
    entries.forEach(entry => {
        const fullPath = path.join(rootDir, entry.name);
        if (entry.isDirectory()) {
            collectPythonFiles(fullPath, baseDir, out);
        } else if (entry.isFile() && /\.(py|mpy)$/i.test(entry.name)) {
            const relPosix = path.relative(baseDir, fullPath).replace(/\\/g, '/');
            out.push({localPath: fullPath, relPath: relPosix});
        }
    });
    return out;
};

/**
 * Upload MicroPython (`main.py` + extension `/lib/*.py` files) over Serial Raw-REPL using bundled `obmpy`,
 * or flash a MicroPython `.bin` firmware image via `esptool`.
 */
class MicroPythonUploader {
    constructor (peripheralPath, config, userDataPath, toolsPath, sendstd, sendRemoteRequest) {
        this._peripheralPath = peripheralPath;
        this._config = config || {};
        this._userDataPath = userDataPath;
        this._toolsPath = toolsPath;
        this._sendstd = typeof sendstd === 'function' ? sendstd : () => {};
        this._sendRemoteRequest = typeof sendRemoteRequest === 'function' ? sendRemoteRequest : () => {};

        this._abort = false;
        this._activeChild = null;

        const paths = getFirmwareFlasherPaths({
            userDataPath,
            toolsPath
        });
        this._pyPath = paths.pythonBin;
        this._projectPath = path.join(userDataPath || process.cwd(), 'micropython', 'project');
        this._codefilePath = path.join(this._projectPath, 'main.py');
    }

    abortUpload () {
        this._abort = true;
        abortFirmwareFlash();
        if (this._activeChild) {
            try {
                this._activeChild.kill();
            } catch (err) {
                // Ignore kill errors if process already exited.
            }
        }
    }

    _buildObmpyBaseArgs () {
        const obmpyOpts = (this._config && this._config.obmpyOptions) || {};
        const serialCfg = (this._config && this._config.serialConfig) || {};
        const baud = String(obmpyOpts.baudRate || obmpyOpts.baud || serialCfg.baudRate || 115200);
        const rts = Object.prototype.hasOwnProperty.call(obmpyOpts, 'rts') ?
            Boolean(obmpyOpts.rts) :
            (Object.prototype.hasOwnProperty.call(serialCfg, 'rts') ? Boolean(serialCfg.rts) : false);
        const dtr = Object.prototype.hasOwnProperty.call(obmpyOpts, 'dtr') ?
            Boolean(obmpyOpts.dtr) :
            (Object.prototype.hasOwnProperty.call(serialCfg, 'dtr') ? Boolean(serialCfg.dtr) : false);
        const delay = typeof obmpyOpts.delay === 'number' ? String(obmpyOpts.delay) : '0.2';
        const abortTime = String(obmpyOpts.abortTime || 2);

        return [
            '-m', 'obmpy',
            '--port', this._peripheralPath,
            '--baud', baud,
            '--delay', delay,
            '--rts', rts ? 'true' : 'false',
            '--dtr', dtr ? 'true' : 'false',
            '--abort-time', abortTime
        ];
    }

    _runObmpy (subArgs, options = {}) {
        return new Promise((resolve, reject) => {
            if (this._abort) {
                resolve({status: 'Aborted', stdout: '', stderr: ''});
                return;
            }
            if (!fs.existsSync(this._pyPath)) {
                reject(new Error(`Missing bundled Python binary at "${this._pyPath}".`));
                return;
            }

            const args = this._buildObmpyBaseArgs().concat(subArgs);
            const child = spawn(this._pyPath, args, {
                windowsHide: true,
                env: Object.assign({}, process.env, {
                    PYTHONUNBUFFERED: '1'
                })
            });
            this._activeChild = child;

            let stdout = '';
            let stderr = '';

            child.stdout.on('data', buf => {
                const text = buf.toString('utf8');
                stdout += text;
                if (options.echoStdout) {
                    this._sendstd(ansi.clear + text);
                }
            });

            child.stderr.on('data', buf => {
                const text = buf.toString('utf8');
                stderr += text;
                if (!options.suppressStderr) {
                    this._sendstd(ansi.red + text);
                }
            });

            const timer = setInterval(() => {
                if (this._abort && this._activeChild === child) {
                    try {
                        child.kill();
                    } catch (err) {
                        // Ignore kill failure.
                    }
                }
            }, ABORT_CHECK_MS);

            child.on('error', err => {
                clearInterval(timer);
                if (this._activeChild === child) {
                    this._activeChild = null;
                }
                reject(err);
            });

            child.on('close', exitCode => {
                clearInterval(timer);
                if (this._activeChild === child) {
                    this._activeChild = null;
                }
                if (this._abort || exitCode === null) {
                    resolve({status: 'Aborted', stdout, stderr});
                    return;
                }
                if (exitCode !== 0) {
                    const combined = `${stderr}\n${stdout}`.trim();
                    if (/could not enter raw repl/i.test(combined)) {
                        reject(new Error(
                            'Could not enter MicroPython Raw REPL. ' +
                            'Check USB connection or click Upload Firmware to flash MicroPython (.bin).'
                        ));
                        return;
                    }
                    reject(new Error(combined || `obmpy exited with code ${exitCode}`));
                    return;
                }
                resolve({status: 'Success', stdout, stderr});
            });
        });
    }

    _ensureRemoteDir (remoteDir) {
        const cleanDir = String(remoteDir || '').replace(/\\/g, '/');
        if (!cleanDir || cleanDir === '/') {
            return Promise.resolve({status: 'Success'});
        }
        return this._runObmpy(['mkdir', '--exists-okay', '--make-parents', cleanDir], {
            suppressStderr: true
        });
    }

    /**
     * Write generated Python code (`main.py`) and extension `/lib/*.py` dependencies to the board.
     * @param {string} code - generated MicroPython source.
     * @returns {Promise<string>} `'Success'` or `'Aborted'`.
     */
    async flash (code) {
        fs.ensureDirSync(this._projectPath);
        fs.writeFileSync(this._codefilePath, String(code || ''), 'utf8');

        const filesToUpload = [{
            localPath: this._codefilePath,
            remotePath: 'main.py'
        }];

        const normalizeLibDirs = (raw, out = []) => {
            if (typeof raw === 'string') {
                const clean = raw.trim();
                if (clean && !out.includes(clean)) {
                    out.push(clean);
                }
            } else if (Array.isArray(raw)) {
                raw.forEach(item => normalizeLibDirs(item, out));
            }
            return out;
        };
        const libs = normalizeLibDirs(this._config.library);
        const createdDirs = new Set();
        libs.forEach(libDir => {
            const resolvedDir = (path.basename(libDir) === '.arduino-libs' &&
                fs.existsSync(path.join(path.dirname(libDir), 'lib'))) ?
                path.join(path.dirname(libDir), 'lib') :
                libDir;
            collectPythonFiles(resolvedDir).forEach(item => {
                const remotePath = `/lib/${item.relPath}`;
                const parentDir = path.posix.dirname(remotePath);
                if (parentDir && parentDir !== '/') {
                    createdDirs.add(parentDir);
                }
                filesToUpload.push({
                    localPath: item.localPath,
                    remotePath
                });
            });
        });

        this._sendstd(`${ansi.clear}Connecting to MicroPython Raw REPL on ${this._peripheralPath}...\n`);
        const probeRes = await this._runObmpy(['ls', '/']);
        if (probeRes.status === 'Aborted' || this._abort) {
            return 'Aborted';
        }

        for (const remoteDir of createdDirs) {
            const dirRes = await this._ensureRemoteDir(remoteDir);
            if (dirRes.status === 'Aborted' || this._abort) {
                return 'Aborted';
            }
        }

        for (const fileEntry of filesToUpload) {
            this._sendstd(`${ansi.clear}Uploading ${fileEntry.remotePath}...\n`);
            const putRes = await this._runObmpy(['put', fileEntry.localPath, fileEntry.remotePath]);
            if (putRes.status === 'Aborted' || this._abort) {
                return 'Aborted';
            }
        }

        this._sendstd(`${ansi.green_dark}Uploaded main.py to MicroPython successfully!\n`);
        return 'Success';
    }

    /**
     * Flash MicroPython `.bin` firmware using bundled `esptool` when triggered from Upload Firmware.
     * @returns {Promise<string>} `'Success'` or `'Aborted'`.
     */
    async flashFirmware () {
        const cfg = this._config || {};
        const firmwareUrl = cfg.firmwareUrl || cfg.url || '';
        const firmwarePath = cfg.firmwarePath || cfg.filePath || '';
        const files = Array.isArray(cfg.files) ? cfg.files : null;
        if (!firmwareUrl && !firmwarePath && (!files || files.length === 0)) {
            throw new Error('No MicroPython firmware URL or binary configured for this board.');
        }

        const res = await flashMicroPythonFirmware({
            port: this._peripheralPath,
            chip: cfg.chip || 'auto',
            baud: cfg.flashBaud || '460800',
            address: cfg.flashAddress || cfg.address,
            url: firmwareUrl,
            filePath: firmwarePath,
            files,
            eraseFlash: Boolean(cfg.eraseFlash),
            releaseActivePort: false,
            toolsPath: this._toolsPath
        }, null, progress => {
            if (progress && progress.line) {
                this._sendstd(`${ansi.clear}${progress.line}\n`);
            }
        });

        if (res && res.aborted) {
            return 'Aborted';
        }
        return 'Success';
    }
}

export default MicroPythonUploader;
