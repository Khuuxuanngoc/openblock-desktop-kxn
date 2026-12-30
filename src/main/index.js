import {BrowserWindow, Menu, app, dialog, ipcMain, shell, systemPreferences} from 'electron';
import * as remote from '@electron/remote/main';
import fs from 'fs-extra';
import path from 'path';
import {URL} from 'url';
import {promisify} from 'util';

import argv from './argv';
import {getFilterForExtension} from './FileFilters';
import telemetry from './OpenblockDesktopTelemetry';
import Updater from './OpenblockDesktopUpdater';
import DesktopLink from './OpenblockDesktopLink.js';
import MacOSMenu from './MacOSMenu';
import {
    deleteCustomBoard,
    exportCustomBoardToPackage,
    getCustomBoardsDir,
    imageFileToDataUri,
    importCustomBoardPackage,
    listCustomBoards,
    resizeImageDataUri,
    saveCustomBoard
} from './customBoardsStore';
import {
    deleteCustomExtension,
    exportCustomExtensionToZip,
    getCustomExtensionScripts,
    getCustomExtensionSources,
    getCustomExtensionsDir,
    importCustomExtensionFromFile,
    importCustomExtensionFromFolder,
    installBundledTutorialsFromExtensionDirs,
    listCustomExtensions,
    readLibFilesRecursive,
    saveCustomExtension
} from './customExtensionsStore';
import {
    addOrActivateBoardRegistry,
    fetchOnlineBoardsRegistry,
    getOfficialBoardBuyUrls,
    getOnlineBoardConfig,
    installOnlineBoard,
    installOrLoadBoardFromUrl,
    removeBoardRegistryUrl,
    seedBundledDefaultBoards
} from './onlineBoardManager';
import {
    addOrActivateRegistry,
    fetchOnlineRegistry,
    getOfficialExtensionBuyUrls,
    getOnlineExtensionConfig,
    installOnlineExtension,
    installOrLoadFromUrl,
    removeRegistryUrl
} from './onlineExtensionManager';
import {
    deleteCustomGif,
    deleteCustomTutorial,
    exportCustomTutorialToArchive,
    exportGifDataUriToFile,
    getCustomTutorialSources,
    getCustomTutorialsDir,
    importCustomTutorialFromArchive,
    listCustomGifs,
    listCustomTutorials,
    readProjectFileAttachment,
    readTutorialImageDataUri,
    saveCustomGif,
    saveCustomTutorial
} from './customTutorialsStore';
import {
    addOrActivateTutorialRegistry,
    addUserTutorialRegistry,
    fetchAllOnlineTutorials,
    getOnlineTutorialConfig,
    getSanitizedTutorialConfigForRenderer,
    importLocalTutorialsManifest,
    loadTutorialSampleProject,
    removeTutorialRegistryUrl
} from './onlineTutorialManager';
import {
    extractProjectExtensionIds,
    packTutorialToMketBuffer
} from '../common/tutorialPackage';
import {
    abortFirmwareFlash,
    downloadFirmwareToCache,
    flashMicroPythonFirmware,
    listSerialPorts
} from './firmwareFlasher';
import {normalizeGitHubFileUrl} from './githubRegistryClient';
import {
    checkAddonUpdates,
    clearAddonBundle,
    confirmAddonBootHealthy,
    getAddonStatus,
    getBootRendererAddonPayload,
    importLocalAddonFile,
    installAddonUpdate,
    removeAddonRegistryUrl,
    rollbackAddonBundle,
    setAddonsEnabled,
    syncAddonSilent
} from './addonManager';
import {startAddonAutoSync} from './addonAutoSync';
import {
    addBoardManagerUrl,
    checkFqbnCoreAvailability,
    ensureBoardCoreInstalled,
    getArduinoCoreStatus,
    getBoardDetails,
    installCore,
    listCoreBoards,
    removeBoardManagerUrl,
    searchCores,
    uninstallCore,
    updateCoreIndex
} from './arduinoCoreManager';
import log from '../common/log.js';
import {productName, version} from '../../package.json';

import {v4 as uuidv4} from 'uuid';
import ElectronStore from 'electron-store';
import formatMessage from 'format-message';
import locales from 'openblock-l10n/locales/desktop-msgs';

const storage = new ElectronStore();
const desktopLink = new DesktopLink();

const rebrandMessages = rawLocales => Object.keys(rawLocales).reduce((acc, localeKey) => {
    const entries = rawLocales[localeKey];
    acc[localeKey] = Object.keys(entries).reduce((msgAcc, msgKey) => {
        const val = entries[msgKey];
        msgAcc[msgKey] = typeof val === 'string' ? val.replace(/Open[Bb]lock/g, productName) : val;
        return msgAcc;
    }, {});
    return acc;
}, {});

const LOCALE_STORAGE_KEY = 'mkeblock.locale';

const desktopTranslations = rebrandMessages(locales);
desktopTranslations.vi = Object.assign({}, desktopTranslations.en || {}, {
    'index.cameraPermissionDeniedMessage': 'Quyền sử dụng camera đã bị từ chối. MKEBlock sẽ không thể chụp ảnh hoặc dùng khối cảm biến video.', // eslint-disable-line max-len
    'index.cameraPermissionDeniedTitle': 'Từ chối quyền Camera',
    'index.connectionTimeOut': 'Kết nối quá hạn, vui lòng kiểm tra mạng và thử lại.',
    'index.continueMainUpdate': 'Tiếp tục kiểm tra cập nhật',
    'index.failedLoadProject': 'Không thể mở dự án từ tệp:',
    'index.internetDisconnectedError': 'Mất kết nối Internet, vui lòng kiểm tra mạng và thử lại.',
    'index.leave': 'Rời đi',
    'index.microphonePermissionDeniedMessage': 'Quyền sử dụng micro đã bị từ chối. MKEBlock sẽ không thể ghi âm hoặc đo độ ồn.', // eslint-disable-line max-len
    'index.microphonePermissionDeniedTitle': 'Từ chối quyền Micro',
    'index.openDownloadLink': 'Mở trang tải về',
    'index.permissionDeniedInstructions': 'Để thay đổi quyền cho MKEBlock, hãy kiểm tra cài đặt hệ thống và khởi động lại MKEBlock.', // eslint-disable-line max-len
    'index.permissionDeniedMessage': 'Một quyền truy cập đã bị từ chối.',
    'index.permissionDeniedTitle': 'Bị từ chối quyền',
    'index.questionLeave': `Rời khỏi ${productName}?`,
    'index.questionLeaveDetail': 'Mọi thay đổi chưa lưu sẽ bị mất.',
    'index.saveFailed': 'Lưu thất bại:',
    'index.saveFailedTitle': 'Lưu dự án thất bại',
    'index.stay': 'Ở lại',
    'index.systemRestartRequired': 'Cài đặt hoàn tất, vui lòng khởi động lại máy tính.'
});

const savedInitialLocale = String(storage.get(LOCALE_STORAGE_KEY, 'en') || 'en').toLowerCase();
formatMessage.setup({
    translations: desktopTranslations,
    locale: desktopTranslations[savedInitialLocale] ? savedInitialLocale : 'en'
});

// suppress deprecation warning; this will be the default in Electron 9
app.allowRendererProcessReuse = true;

// allow connect to localhost
app.commandLine.appendSwitch('allow-insecure-localhost', 'true');

// enable gpu and ignore gpu blacklist
app.commandLine.hasSwitch('enable-gpu');
app.commandLine.hasSwitch('ignore-gpu-blacklist');

telemetry.appWasOpened();

const defaultSize = {width: 1620, height: 900};

const isDevelopment = process.env.NODE_ENV !== 'production';

const devToolKey = ((process.platform === 'darwin') ?
    { // macOS: command+option+i
        alt: true, // option
        control: false,
        meta: true, // command
        shift: false,
        code: 'KeyI'
    } : { // Windows: control+shift+i
        alt: false,
        control: true,
        meta: false, // Windows key
        shift: true,
        code: 'KeyI'
    }
);

// global window references prevent them from being garbage-collected
const _windows = {};

// enable connecting to Scratch Link even if we DNS / Internet access is not available
// this must happen BEFORE the app ready event!
app.commandLine.appendSwitch('host-resolver-rules', 'MAP device-manager.scratch.mit.edu 127.0.0.1');

const displayPermissionDeniedWarning = (browserWindow, permissionType) => {
    let title;
    let message;
    switch (permissionType) {
    case 'camera':
        title = formatMessage({
            id: 'index.cameraPermissionDeniedTitle',
            default: 'Camera Permission Denied',
            description: 'prompt for camera permission denied'
        });
        message = formatMessage({
            id: 'index.cameraPermissionDeniedMessage',
            default: 'Permission to use the camera has been denied. ' +
                `${productName} will not be able to take a photo or use video sensing blocks.`,
            description: 'message for camera permission denied'
        });
        break;
    case 'microphone':
        title = formatMessage({
            id: 'index.microphonePermissionDeniedTitle',
            default: 'Microphone Permission Denied',
            description: 'prompt for microphone permission denied'
        });
        message = formatMessage({
            id: 'index.microphonePermissionDeniedMessage',
            default: 'Permission to use the microphone has been denied. ' +
                    `${productName} will not be able to record sounds or detect loudness.`,
            description: 'message for microphone permission denied'
        });
        break;
    default: // shouldn't ever happen...
        title = formatMessage({
            id: 'index.permissionDeniedTitle',
            default: 'Permission Denied',
            description: 'prompt for permission denied'
        });
        message = formatMessage({
            id: 'index.permissionDeniedMessage',
            default: 'A permission has been denied.',
            description: 'message for permission denied'
        });
    }

    let instructions;
    switch (process.platform) {
    case 'darwin':
        instructions = formatMessage({
            id: 'index.darwinPermissionDeniedInstructions',
            default: `To change ${productName} permissions, please check "Security & Privacy" in System Preferences.`,
            description: 'prompt for fix darwin permission denied instructions'
        });
        break;
    default:
        instructions = formatMessage({
            id: 'index.permissionDeniedInstructions',
            default: `To change ${productName} permissions, ` +
                `please check your system settings and restart ${productName}.`,
            description: 'prompt for fix permission denied instructions'
        });
        break;
    }
    message = `${message}\n\n${instructions}`;

    dialog.showMessageBox(browserWindow, {type: 'warning', title, message});
};

/**
 * Build an absolute URL from a relative one, optionally adding search query parameters.
 * The base of the URL will depend on whether or not the application is running in development mode.
 * @param {string} url - the relative URL, like 'index.html'
 * @param {*} search - the optional "search" parameters (the part of the URL after '?'), like "route=about"
 * @returns {string} - an absolute URL as a string
 */
const makeFullUrl = (url, search = null) => {
    const baseUrl = (isDevelopment ?
        `http://localhost:${process.env.ELECTRON_WEBPACK_WDS_PORT}/` :
        `file://${__dirname}/`
    );
    const fullUrl = new URL(url, baseUrl);
    if (search) {
        fullUrl.search = search; // automatically percent-encodes anything that needs it
    }
    return fullUrl.toString();
};

/**
 * Prompt in a platform-specific way for permission to access the microphone or camera, if Electron supports doing so.
 * Any application-level checks, such as whether or not a particular frame or document should be allowed to ask,
 * should be done before calling this function.
 * This function may return a Promise!
 *
 * @param {string} mediaType - one of Electron's media types, like 'microphone' or 'camera'
 * @returns {boolean|Promise.<boolean>} - true if permission granted, false otherwise.
 */
const askForMediaAccess = mediaType => {
    if (systemPreferences.askForMediaAccess) {
        // Electron currently only implements this on macOS
        // This returns a Promise
        return systemPreferences.askForMediaAccess(mediaType);
    }
    // For other platforms we can't reasonably do anything other than assume we have access.
    return true;
};

const handlePermissionRequest = async (webContents, permission, callback, details) => {
    if (webContents !== _windows.main.webContents) {
        // deny: request came from somewhere other than the main window's web contents
        return callback(false);
    }
    if (!details.isMainFrame) {
        // deny: request came from a subframe of the main window, not the main frame
        return callback(false);
    }
    if (permission !== 'media') {
        // deny: request is for some other kind of access like notifications or pointerLock
        return callback(false);
    }
    const requiredBase = makeFullUrl('');
    if (details.requestingUrl.indexOf(requiredBase) !== 0) {
        // deny: request came from a URL outside of our "sandbox"
        return callback(false);
    }
    let askForMicrophone = false;
    let askForCamera = false;
    for (const mediaType of details.mediaTypes) {
        switch (mediaType) {
        case 'audio':
            askForMicrophone = true;
            break;
        case 'video':
            askForCamera = true;
            break;
        default:
            // deny: unhandled media type
            return callback(false);
        }
    }
    const parentWindow = _windows.main; // if we ever allow media in non-main windows we'll also need to change this
    if (askForMicrophone) {
        const microphoneResult = await askForMediaAccess('microphone');
        if (!microphoneResult) {
            displayPermissionDeniedWarning(parentWindow, 'microphone');
            return callback(false);
        }
    }
    if (askForCamera) {
        const cameraResult = await askForMediaAccess('camera');
        if (!cameraResult) {
            displayPermissionDeniedWarning(parentWindow, 'camera');
            return callback(false);
        }
    }
    return callback(true);
};

const devWindowIconPath = path.join(process.cwd(), 'buildResources', 'MKEBlock.png');
const windowIcon = (isDevelopment && fs.existsSync(devWindowIconPath)) ? devWindowIconPath : null;

const createWindow = ({search = null, url = 'index.html', ...browserWindowOptions}) => {
    const window = new BrowserWindow({
        useContentSize: true,
        show: false,
        ...(windowIcon ? {icon: windowIcon} : {}),
        webPreferences: {
            contextIsolation: false,
            nodeIntegration: true
        },
        ...browserWindowOptions
    });
    const webContents = window.webContents;

    webContents.session.setPermissionRequestHandler(handlePermissionRequest);

    webContents.on('before-input-event', (event, input) => {
        if (input.code === devToolKey.code &&
            input.alt === devToolKey.alt &&
            input.control === devToolKey.control &&
            input.meta === devToolKey.meta &&
            input.shift === devToolKey.shift &&
            input.type === 'keyDown' &&
            !input.isAutoRepeat &&
            !input.isComposing) {
            event.preventDefault();
            webContents.openDevTools({mode: 'detach', activate: true});
        }
    });

    webContents.on('new-window', (event, newWindowUrl) => {
        shell.openExternal(newWindowUrl);
        event.preventDefault();
    });

    const fullUrl = makeFullUrl(url, search);
    window.loadURL(fullUrl);
    window.once('ready-to-show', () => {
        webContents.send('ready-to-show');
    });

    return window;
};

const createAboutWindow = () => {
    const window = createWindow({
        width: 400,
        height: 400,
        parent: _windows.main,
        search: 'route=about',
        title: `About ${productName}`
    });
    return window;
};

const createLicenseWindow = () => {
    const window = createWindow({
        width: _windows.main.width * 0.8,
        height: _windows.main.height * 0.8,
        parent: _windows.main,
        search: 'route=license',
        title: `${productName} License`
    });
    return window;
};

const createPrivacyWindow = () => {
    const window = createWindow({
        width: _windows.main.width * 0.8,
        height: _windows.main.height * 0.8,
        parent: _windows.main,
        search: 'route=privacy',
        title: `${productName} Privacy Policy`
    });
    return window;
};

const createLoadingWindow = () => {
    const window = createWindow({
        width: 800,
        height: 150,
        frame: false,
        resizable: false,
        transparent: true,
        hasShadow: false,
        search: 'route=loading',
        title: `Loading ${productName} ${version}`
    });

    window.once('ready-to-show', () => {
        window.show();
    });

    return window;
};

const getIsProjectSave = downloadItem => {
    switch (downloadItem.getMimeType()) {
    case 'application/x.openblock.ob':
        return true;
    }
    return false;
};

const createMainWindow = () => {
    const window = createWindow({
        width: defaultSize.width,
        height: defaultSize.height,
        title: `${productName} ${version}` // something like "Scratch 3.14"
    });
    const webContents = window.webContents;

    const update = new Updater(webContents, desktopLink.resourceServer);
    remote.initialize();
    remote.enable(webContents);

    webContents.session.on('will-download', (willDownloadEvent, downloadItem) => {
        const isProjectSave = getIsProjectSave(downloadItem);
        const itemPath = downloadItem.getFilename();
        const baseName = path.basename(itemPath);
        const extName = path.extname(baseName);
        const options = {
            defaultPath: baseName
        };
        if (extName) {
            const extNameNoDot = extName.replace(/^\./, '');
            options.filters = [getFilterForExtension(extNameNoDot)];
        }
        const userChosenPath = dialog.showSaveDialogSync(window, options);
        // this will be falsy if the user canceled the save
        if (userChosenPath) {
            const userBaseName = path.basename(userChosenPath);
            const tempPath = path.join(app.getPath('temp'), userBaseName);

            // WARNING: `setSavePath` on this item is only valid during the `will-download` event. Calling the async
            // version of `showSaveDialog` means the event will finish before we get here, so `setSavePath` will be
            // ignored. For that reason we need to call `showSaveDialogSync` above.
            downloadItem.setSavePath(tempPath);

            downloadItem.on('done', async (doneEvent, doneState) => {
                try {
                    if (doneState !== 'completed') {
                        // The download was canceled or interrupted. Cancel the telemetry event and delete the file.
                        throw new Error(`save ${doneState}`); // "save cancelled" or "save interrupted"
                    }
                    await fs.move(tempPath, userChosenPath, {overwrite: true});
                    if (isProjectSave) {
                        const newProjectTitle = path.basename(userChosenPath, extName);
                        webContents.send('setTitleFromSave', {title: newProjectTitle});

                        // "setTitleFromSave" will set the project title but GUI has already reported the telemetry
                        // event using the old title. This call lets the telemetry client know that the save was
                        // actually completed and the event should be committed to the event queue with this new title.
                        telemetry.projectSaveCompleted(newProjectTitle);
                    }
                } catch (e) {
                    if (isProjectSave) {
                        telemetry.projectSaveCanceled();
                    }
                    // don't clean up until after the message box to allow troubleshooting / recovery
                    await dialog.showMessageBox(window, {
                        type: 'error',
                        title: formatMessage({
                            id: 'index.saveFailedTitle',
                            default: 'Failed to save project',
                            description: 'Title for save failed'
                        }),
                        message: `${formatMessage({
                            id: 'index.saveFailed',
                            default: 'Save failed:',
                            description: 'prompt for save failed'
                        })}\n${userChosenPath}`,
                        detail: e.message
                    });
                    fs.exists(tempPath).then(exists => {
                        if (exists) {
                            fs.unlink(tempPath);
                        }
                    });
                }
            });
        } else {
            downloadItem.cancel();
            if (isProjectSave) {
                telemetry.projectSaveCanceled();
            }
        }
    });

    webContents.on('will-prevent-unload', ev => {
        const choice = dialog.showMessageBoxSync(window, {
            title: productName,
            type: 'question',
            message: formatMessage({
                id: 'index.questionLeave',
                default: `Leave ${productName}?`,
                description: 'prompt for leave Openblock'
            }),
            detail: formatMessage({
                id: 'index.questionLeaveDetail',
                default: 'Any unsaved changes will be lost.',
                description: 'detail prompt for leave Openblock'
            }),
            buttons: [
                formatMessage({
                    id: 'index.stay',
                    default: 'Stay',
                    description: 'Label for stay'
                }), formatMessage({
                    id: 'index.leave',
                    default: 'Leave',
                    description: 'Label for leave'
                })
            ],
            cancelId: 0, // closing the dialog means "stay"
            defaultId: 0 // pressing enter or space without explicitly selecting something means "stay"
        });
        const shouldQuit = (choice === 1);
        if (shouldQuit) {
            ev.preventDefault();
        }
    });

    let addonAutoSyncStarted = false;
    let stopAddonAutoSync = null;

    ipcMain.on('loading-completed', () => {
        if (!storage.has('userId')) {
            storage.set('userId', uuidv4());
        }
        const userId = storage.get('userId');
        webContents.send('setUserId', userId);

        webContents.send('setPlatform', process.platform);

        update.checkUpdateAtStartup();

        if (!addonAutoSyncStarted) {
            addonAutoSyncStarted = true;
            stopAddonAutoSync = startAddonAutoSync({
                storage,
                appVersion: version,
                isDevelopment,
                getMainWindow: () => _windows.main
            });
        }
    });

    window.on('closed', () => {
        if (stopAddonAutoSync) {
            stopAddonAutoSync();
            stopAddonAutoSync = null;
        }
    });

    ipcMain.on('reqeustCheckUpdate', () => {
        update.reqeustCheckUpdate(_windows.main);
    });

    ipcMain.on('reqeustUpdate', () => {
        update.reqeustUpdate()
            .then(() => {
                setTimeout(() => {
                    console.log(`INFO: App will restart after 3 seconds`);
                    app.relaunch();
                    app.exit();
                }, 1000 * 3);
            })
            .catch(err => {
                console.error(`ERR!: update failed: ${err}`);
            });
    });

    ipcMain.on('abortUpdate', () => {
        update.abortUpdate();
    });

    return window;
};

if (process.platform === 'darwin') {
    const osxMenu = Menu.buildFromTemplate(MacOSMenu(app));
    Menu.setApplicationMenu(osxMenu);
} else {
    // disable menu for other platforms
    Menu.setApplicationMenu(null);
}

// quit application when all windows are closed
app.on('window-all-closed', () => {
    app.quit();
});

app.on('will-quit', () => {
    telemetry.appWillClose();
});

app.on('activate', () => {
    if (_windows.main === null) {
        createMainWindow();
    }
});

// work around https://github.com/MarshallOfSound/electron-devtools-installer/issues/122
// which seems to be a result of https://github.com/electron/electron/issues/19468
if (process.platform === 'win32') {
    const appUserDataPath = app.getPath('userData');
    const devToolsExtensionsPath = path.join(appUserDataPath, 'DevTools Extensions');
    try {
        fs.unlinkSync(devToolsExtensionsPath);
    } catch (_) {
        // don't complain if the file doesn't exist
    }
}

// create main BrowserWindow when electron is ready
app.on('ready', () => {
    seedBundledDefaultBoards(storage);
    if (isDevelopment) {
        import('electron-devtools-installer').then(importedModule => {
            const {default: installExtension, ...devToolsExtensions} = importedModule;
            const extensionsToInstall = [
                devToolsExtensions.REACT_DEVELOPER_TOOLS,
                devToolsExtensions.REDUX_DEVTOOLS
            ];
            for (const extension of extensionsToInstall) {
                // WARNING: depending on a lot of things including the version of Electron `installExtension` might
                // return a promise that never resolves, especially if the extension is already installed.
                installExtension(extension).then(
                    extensionName => log(`Installed dev extension: ${extensionName}`),
                    errorMessage => log.error(`Error installing dev extension: ${errorMessage}`)
                );
            }
        });
    }

    ipcMain.on('clearCache', () => {
        desktopLink.clearCache();
    });

    ipcMain.on('installDriver', () => {
        desktopLink.installDriver(() => {
            dialog.showMessageBox(_windows.main, {
                type: 'info',
                message: `${formatMessage({
                    id: 'index.systemRestartRequired',
                    default: 'Installation is complete, please restart the system.',
                    description: 'prompt for restart system'
                })}`
            });
        });
    });

    // create a loading windows let user know the app is starting
    _windows.loading = createLoadingWindow();
    _windows.loading.once('show', () => {
        desktopLink.start();

        _windows.main = createMainWindow();
        _windows.main.on('closed', () => {
            delete _windows.main;
        });

        _windows.about = createAboutWindow();
        _windows.about.on('close', event => {
            event.preventDefault();
            _windows.about.hide();
        });
        _windows.license = createLicenseWindow();
        _windows.license.on('close', event => {
            event.preventDefault();
            _windows.license.hide();
        });
        _windows.privacy = createPrivacyWindow();
        _windows.privacy.on('close', event => {
            event.preventDefault();
            _windows.privacy.hide();
        });

        // after finsh load progress show main window and close loading window
        _windows.main.show();
        _windows.loading.close();
        delete _windows.loading;
    });
});

ipcMain.on('open-about-window', () => {
    _windows.about.show();
});

ipcMain.on('open-license-window', () => {
    _windows.license.show();
});

ipcMain.on('open-privacy-policy-window', () => {
    _windows.privacy.show();
});

ipcMain.on('get-saved-locale', event => {
    const saved = String(storage.get(LOCALE_STORAGE_KEY, 'en') || 'en').toLowerCase();
    event.returnValue = saved || 'en';
});

ipcMain.on('set-locale', (event, arg) => {
    const cleanLocale = String(arg || 'en').trim()
        .toLowerCase() || 'en';
    storage.set(LOCALE_STORAGE_KEY, cleanLocale);
    formatMessage.setup({locale: desktopTranslations[cleanLocale] ? cleanLocale : 'en'});
});


// start loading initial project data before the GUI needs it so the load seems faster
let initialProjectFilePath = '';

const initialProjectDataPromise = (async () => {
    if (argv._.length === 0) {
        // no command line argument means no initial project data
        return;
    }
    if (argv._.length > 1) {
        log.warn(`Expected 1 command line argument but received ${argv._.length}.`);
    }
    const projectPath = argv._[argv._.length - 1];
    try {
        const projectData = await promisify(fs.readFile)(projectPath, null);
        initialProjectFilePath = path.resolve(projectPath);
        return projectData;
    } catch (e) {
        dialog.showMessageBox(_windows.main, {
            type: 'error',
            title: 'Failed to load project',
            message: `${formatMessage({
                id: 'index.failedLoadProject',
                default: 'Could not load project from file:',
                description: 'prompt for failed to load project'
            })}\n${projectPath}`,
            detail: e.message
        });
    }
    // load failed: initial project data undefined
})(); // IIFE

ipcMain.handle('get-initial-project-data', () => initialProjectDataPromise);

ipcMain.handle('project-file:get-initial-meta', () => {
    if (!initialProjectFilePath) {
        return {filePath: '', title: ''};
    }
    const ext = path.extname(initialProjectFilePath);
    return {
        filePath: initialProjectFilePath,
        title: path.basename(initialProjectFilePath, ext)
    };
});

const LAST_PROJECT_DIR_KEY = 'mkeblock.lastProjectDir';

const getDefaultProjectsDir = () => path.join(app.getPath('documents'), productName);

const resolveProjectsDialogDir = async () => {
    const fallbackDir = getDefaultProjectsDir();
    await fs.ensureDir(fallbackDir);
    const saved = String(storage.get(LAST_PROJECT_DIR_KEY) || '').trim();
    if (saved && (await fs.pathExists(saved))) {
        return saved;
    }
    return fallbackDir;
};

const sanitizeProjectFileTitle = rawTitle => {
    const stripped = String(rawTitle || '')
        .replace(/\.(mkeb|ob|sb3|sb2|sb)$/i, '')
        .replace(/[<>:"/\\|?*]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return (stripped || `${productName} Project`).slice(0, 100);
};

ipcMain.handle('project-file:pick-open', async () => {
    try {
        const parentWindow = BrowserWindow.getFocusedWindow() || _windows.main;
        const defaultPath = await resolveProjectsDialogDir();
        const picked = await dialog.showOpenDialog(parentWindow, {
            title: `Open ${productName} Project`,
            defaultPath,
            filters: [
                {name: `${productName} Project`, extensions: ['mkeb', 'ob', 'sb', 'sb2', 'sb3']},
                {name: 'All Files', extensions: ['*']}
            ],
            properties: ['openFile']
        });
        if (picked.canceled || !picked.filePaths || picked.filePaths.length === 0) {
            return {ok: false, canceled: true};
        }
        const filePath = path.resolve(picked.filePaths[0]);
        const data = await fs.readFile(filePath);
        storage.set(LAST_PROJECT_DIR_KEY, path.dirname(filePath));
        const ext = path.extname(filePath);
        const title = path.basename(filePath, ext);
        return {
            ok: true,
            canceled: false,
            filePath,
            fileName: path.basename(filePath),
            title,
            data: Uint8Array.from(data)
        };
    } catch (err) {
        return {ok: false, canceled: false, error: err.message};
    }
});

ipcMain.handle('project-file:save', async (event, payload = {}) => {
    try {
        const parentWindow = BrowserWindow.getFocusedWindow() || _windows.main;
        const cleanTitle = sanitizeProjectFileTitle(payload.projectTitle);
        const dataBuf = Buffer.from(payload.data || []);
        const existingPath = payload.currentFilePath ? path.resolve(String(payload.currentFilePath)) : '';
        const forceSaveAs = Boolean(payload.forceSaveAs);

        if (!forceSaveAs && existingPath) {
            const existingDir = path.dirname(existingPath);
            const rawExt = path.extname(existingPath).toLowerCase();
            const directExt = rawExt === '.ob' ? '.ob' : '.mkeb';
            const targetPath = path.join(existingDir, `${cleanTitle}${directExt}`);
            await fs.ensureDir(existingDir);

            let shouldUseSaveAs = false;
            if (targetPath !== existingPath && (await fs.pathExists(targetPath))) {
                const choice = dialog.showMessageBoxSync(parentWindow, {
                    type: 'question',
                    title: productName,
                    message: `File "${path.basename(targetPath)}" đã tồn tại trong thư mục này.`,
                    detail: 'Bạn muốn ghi đè và đổi tên file hiện tại, hay chọn nơi lưu mới?',
                    buttons: ['Ghi đè & Đổi tên', 'Lưu thành file khác...', 'Hủy'],
                    defaultId: 0,
                    cancelId: 2
                });
                if (choice === 2) {
                    return {ok: false, canceled: true};
                }
                if (choice === 1) {
                    shouldUseSaveAs = true;
                }
            }

            if (!shouldUseSaveAs) {
                await fs.writeFile(targetPath, dataBuf);
                let renamedFrom = '';
                if (targetPath !== existingPath && (await fs.pathExists(existingPath))) {
                    await fs.unlink(existingPath);
                    renamedFrom = existingPath;
                }
                storage.set(LAST_PROJECT_DIR_KEY, existingDir);
                if (_windows.main && !_windows.main.isDestroyed()) {
                    _windows.main.webContents.send('setTitleFromSave', {title: cleanTitle});
                }
                return {
                    ok: true,
                    canceled: false,
                    savedDirect: true,
                    renamedFrom,
                    filePath: targetPath,
                    fileName: path.basename(targetPath),
                    title: cleanTitle
                };
            }
        }

        const baseDir = existingPath ? path.dirname(existingPath) : await resolveProjectsDialogDir();
        await fs.ensureDir(baseDir);
        const picked = await dialog.showSaveDialog(parentWindow, {
            title: `Save ${productName} Project`,
            defaultPath: path.join(baseDir, `${cleanTitle}.mkeb`),
            filters: [
                {name: `${productName} Project`, extensions: ['mkeb']},
                {name: 'Legacy OpenBlock Project', extensions: ['ob']}
            ]
        });
        if (picked.canceled || !picked.filePath) {
            return {ok: false, canceled: true};
        }
        let chosenPath = path.resolve(picked.filePath);
        if (!path.extname(chosenPath)) {
            chosenPath = `${chosenPath}.mkeb`;
        }
        await fs.writeFile(chosenPath, dataBuf);
        storage.set(LAST_PROJECT_DIR_KEY, path.dirname(chosenPath));
        const savedTitle = path.basename(chosenPath, path.extname(chosenPath));
        if (_windows.main && !_windows.main.isDestroyed()) {
            _windows.main.webContents.send('setTitleFromSave', {title: savedTitle});
        }
        return {
            ok: true,
            canceled: false,
            savedDirect: false,
            filePath: chosenPath,
            fileName: path.basename(chosenPath),
            title: savedTitle
        };
    } catch (err) {
        return {ok: false, canceled: false, error: err.message};
    }
});

const sanitizeBoardBuyUrls = boards => {
    const officialMap = getOfficialBoardBuyUrls(storage);
    return (Array.isArray(boards) ? boards : []).map(board => {
        if (!board || typeof board !== 'object') {
            return board;
        }
        const cleaned = Object.assign({}, board);
        delete cleaned.buyLink;
        if (officialMap[cleaned.deviceId]) {
            cleaned.buyUrl = officialMap[cleaned.deviceId];
        } else {
            delete cleaned.buyUrl;
        }
        return cleaned;
    });
};

const sanitizeExtensionBuyUrls = extensions => {
    const officialMap = getOfficialExtensionBuyUrls(storage);
    return (Array.isArray(extensions) ? extensions : []).map(ext => {
        if (!ext || typeof ext !== 'object') {
            return ext;
        }
        const cleaned = Object.assign({}, ext);
        delete cleaned.buyLink;
        cleaned.buyUrl = officialMap[cleaned.extensionId] || '';
        return cleaned;
    });
};

ipcMain.handle('custom-boards:list', () => {
    seedBundledDefaultBoards(storage);
    const res = listCustomBoards();
    return Object.assign({}, res, {
        boards: sanitizeBoardBuyUrls(res.boards),
        policy: getOnlineBoardConfig(storage).policy
    });
});

ipcMain.handle('custom-boards:save', (event, rawConfig) => {
    try {
        const res = saveCustomBoard(rawConfig);
        return Object.assign({}, res, {
            boards: sanitizeBoardBuyUrls(res.boards)
        });
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-boards:delete', (event, deviceId) => {
    try {
        const res = deleteCustomBoard(deviceId);
        return Object.assign({}, res, {
            boards: sanitizeBoardBuyUrls(res.boards)
        });
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-boards:import-file', async () => {
    try {
        const result = await dialog.showOpenDialog(_windows.main, {
            title: 'Import Custom Board Package (.zip) or Config (.json)',
            filters: [
                {name: 'Board Package / Config', extensions: ['zip', 'json']},
                {name: 'All Files', extensions: ['*']}
            ],
            properties: ['openFile', 'multiSelections']
        });
        if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
            return {canceled: true};
        }
        const imported = [];
        let latestResult = null;
        for (const filePath of result.filePaths) {
            latestResult = await importCustomBoardPackage(filePath);
            imported.push(...latestResult.imported);
        }
        return {
            ok: true,
            canceled: false,
            imported: imported,
            boards: sanitizeBoardBuyUrls(latestResult ? latestResult.boards : listCustomBoards().boards),
            configDir: latestResult ? latestResult.configDir : getCustomBoardsDir()
        };
    } catch (err) {
        return {ok: false, canceled: false, error: err.message};
    }
});

ipcMain.handle('custom-boards:export-file', async (event, rawConfig) => {
    try {
        const baseId = (rawConfig && rawConfig.id) || 'custom-board';
        const baseBoard = (rawConfig && rawConfig.baseBoard) || '';
        const prefix = baseBoard ? `${baseId}_${baseBoard}` : baseId;
        const result = await dialog.showSaveDialog(_windows.main, {
            title: 'Export Custom Board Package',
            defaultPath: path.join(getCustomBoardsDir(), `${prefix}.zip`),
            filters: [
                {name: 'Board Zip Package (.zip)', extensions: ['zip']},
                {name: 'JSON Config (.json)', extensions: ['json']}
            ]
        });
        if (result.canceled || !result.filePath) {
            return {canceled: true};
        }
        const exportRes = await exportCustomBoardToPackage(rawConfig, result.filePath);
        return {
            ok: true,
            canceled: false,
            filePath: exportRes.filePath,
            format: exportRes.format,
            files: exportRes.files
        };
    } catch (err) {
        return {ok: false, canceled: false, error: err.message};
    }
});

ipcMain.handle('custom-boards:pick-icon', async (event, resizeOptions) => {
    try {
        const result = await dialog.showOpenDialog(_windows.main, {
            title: 'Select Board Icon',
            filters: [
                {name: 'Images', extensions: ['svg', 'png', 'jpg', 'jpeg', 'gif', 'webp']}
            ],
            properties: ['openFile']
        });
        if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
            return {canceled: true};
        }
        let dataUri = imageFileToDataUri(result.filePaths[0]);
        if (dataUri && resizeOptions && (resizeOptions.maxWidth || resizeOptions.maxHeight)) {
            dataUri = resizeImageDataUri(dataUri, resizeOptions);
        }
        return {ok: true, canceled: false, dataUri};
    } catch (err) {
        return {ok: false, canceled: false, error: err.message};
    }
});

ipcMain.handle('custom-boards:resize-icon', (event, dataUri, resizeOptions) => {
    try {
        return {
            ok: true,
            dataUri: resizeImageDataUri(dataUri, resizeOptions || {})
        };
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-boards:open-folder', async () => {
    const dir = getCustomBoardsDir();
    const errMsg = await shell.openPath(dir);
    return {ok: !errMsg, configDir: dir, error: errMsg || null};
});

ipcMain.handle('custom-extensions:list', (event, locale) => {
    const res = listCustomExtensions(locale);
    return Object.assign({}, res, {
        extensions: sanitizeExtensionBuyUrls(res.extensions)
    });
});

ipcMain.handle('custom-extensions:get-scripts', (event, extensionId, locale) => {
    try {
        return {ok: true, ...getCustomExtensionScripts(extensionId, locale)};
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-extensions:get-sources', (event, extensionId, locale) => {
    try {
        return {ok: true, ...getCustomExtensionSources(extensionId, locale)};
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-extensions:save', (event, payload, locale) => {
    try {
        return saveCustomExtension(payload, locale);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-extensions:delete', (event, extensionId, locale) => {
    try {
        return deleteCustomExtension(extensionId, locale);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-extensions:import-file', async (event, locale) => {
    try {
        const result = await dialog.showOpenDialog(_windows.main, {
            title: 'Import MKEBlock / mBlock Extension (.zip, .mext, or index.js)',
            filters: [
                {name: 'MKEBlock / mBlock Extension', extensions: ['zip', 'mext', 'js']},
                {name: 'mBlock Extension (.mext)', extensions: ['mext']},
                {name: 'Zip Archives', extensions: ['zip']},
                {name: 'All Files', extensions: ['*']}
            ],
            properties: ['openFile', 'multiSelections']
        });
        if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
            return {canceled: true};
        }
        const imported = [];
        const importedTutorials = [];
        const seenTutIds = new Set();
        let latestResult = null;
        for (const filePath of result.filePaths) {
            latestResult = await importCustomExtensionFromFile(filePath, locale);
            imported.push(...(latestResult.imported || []));
            if (Array.isArray(latestResult.importedTutorials) && latestResult.importedTutorials.length > 0) {
                latestResult.importedTutorials.forEach(t => {
                    if (t && !seenTutIds.has(t.id)) {
                        seenTutIds.add(t.id);
                        importedTutorials.push(t);
                    }
                });
            } else if (Array.isArray(latestResult.imported) && latestResult.imported.length > 0) {
                const extraTuts = await installBundledTutorialsFromExtensionDirs(
                    latestResult.imported.map(item => item && item.extDir).filter(Boolean)
                );
                extraTuts.forEach(t => {
                    if (t && !seenTutIds.has(t.id)) {
                        seenTutIds.add(t.id);
                        importedTutorials.push(t);
                    }
                });
            }
        }
        return {
            ok: true,
            canceled: false,
            imported: imported,
            importedTutorials: importedTutorials,
            extensions: latestResult ? latestResult.extensions : listCustomExtensions(locale).extensions,
            extensionsDir: latestResult ? latestResult.extensionsDir : getCustomExtensionsDir()
        };
    } catch (err) {
        return {ok: false, canceled: false, error: err.message};
    }
});

ipcMain.handle('custom-extensions:import-folder', async (event, locale) => {
    try {
        const result = await dialog.showOpenDialog(_windows.main, {
            title: 'Select MKEBlock Extension Folder',
            properties: ['openDirectory']
        });
        if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
            return {canceled: true};
        }
        const res = importCustomExtensionFromFolder(result.filePaths[0], locale);
        const importedTutorials = await installBundledTutorialsFromExtensionDirs(
            (res.imported || []).map(item => item && item.extDir).filter(Boolean)
        );
        return {
            ok: true,
            canceled: false,
            imported: res.imported,
            importedTutorials: importedTutorials,
            extensions: res.extensions,
            extensionsDir: res.extensionsDir
        };
    } catch (err) {
        return {ok: false, canceled: false, error: err.message};
    }
});

ipcMain.handle('custom-extensions:export-zip', async (event, payload) => {
    try {
        const defaultName = `${(payload && payload.extensionId) || 'custom-extension'}.zip`;
        const result = await dialog.showSaveDialog(_windows.main, {
            title: 'Export Extension Archive (.zip)',
            defaultPath: path.join(getCustomExtensionsDir(), defaultName),
            filters: [{name: 'Zip Archive', extensions: ['zip']}]
        });
        if (result.canceled || !result.filePath) {
            return {canceled: true};
        }
        let exportPayload = payload || {};
        if (exportPayload.includeTutorial && !exportPayload.bundledTutorialBuffer) {
            let tutSource = exportPayload.bundledTutorialPayload || null;
            if (!tutSource && exportPayload.tutorialId) {
                try {
                    tutSource = await getCustomTutorialSources(exportPayload.tutorialId);
                } catch (err) {
                    // Tutorial might not be in custom store; allow caller-provided fallback or skip gracefully.
                }
            }
            if (tutSource) {
                const {buffer} = await packTutorialToMketBuffer(tutSource);
                exportPayload = Object.assign({}, exportPayload, {
                    bundledTutorialBuffer: buffer,
                    bundledTutorialName: 'tutorial.mket'
                });
            }
        }
        const res = await exportCustomExtensionToZip(exportPayload, result.filePath);
        return {
            ok: true,
            canceled: false,
            filePath: res.filePath,
            includedTutorial: Boolean(exportPayload.bundledTutorialBuffer)
        };
    } catch (err) {
        return {ok: false, canceled: false, error: err.message};
    }
});

ipcMain.handle('custom-extensions:pick-icon', async () => {
    try {
        const result = await dialog.showOpenDialog(_windows.main, {
            title: 'Select Extension Icon',
            filters: [
                {name: 'Images', extensions: ['png', 'svg', 'jpg', 'jpeg', 'gif', 'webp']}
            ],
            properties: ['openFile']
        });
        if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
            return {canceled: true};
        }
        const filePath = result.filePaths[0];
        const dataUri = imageFileToDataUri(filePath);
        return {
            ok: true,
            canceled: false,
            dataUri,
            fileName: path.basename(filePath)
        };
    } catch (err) {
        return {ok: false, canceled: false, error: err.message};
    }
});

ipcMain.handle('custom-extensions:pick-library-dir', async () => {
    try {
        const result = await dialog.showOpenDialog(_windows.main, {
            title: 'Select Arduino C/C++ Library Folder',
            properties: ['openDirectory']
        });
        if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
            return {canceled: true};
        }
        const dirPath = result.filePaths[0];
        const libFiles = readLibFilesRecursive(dirPath);
        return {ok: true, canceled: false, dirPath, libFiles};
    } catch (err) {
        return {ok: false, canceled: false, error: err.message};
    }
});

ipcMain.handle('custom-extensions:pick-source-files', async () => {
    try {
        const result = await dialog.showOpenDialog(_windows.main, {
            title: 'Select Extension Source Files (.py, .h, .cpp, .js)',
            filters: [
                {
                    name: 'Extension Source Files',
                    extensions: ['py', 'mpy', 'h', 'hpp', 'cpp', 'c', 'cc', 'js', 'json', 'txt', 'properties']
                },
                {name: 'Python / MicroPython', extensions: ['py', 'mpy']},
                {name: 'C/C++ Source Files', extensions: ['h', 'hpp', 'cpp', 'c', 'cc', 'txt', 'properties']},
                {name: 'All Files', extensions: ['*']}
            ],
            properties: ['openFile', 'multiSelections']
        });
        if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
            return {canceled: true};
        }
        const files = result.filePaths.map(filePath => ({
            path: path.basename(filePath),
            content: fs.readFileSync(filePath, 'utf8')
        }));
        return {ok: true, canceled: false, files};
    } catch (err) {
        return {ok: false, canceled: false, error: err.message};
    }
});

ipcMain.handle('custom-extensions:open-folder', async () => {
    const dir = getCustomExtensionsDir();
    const errMsg = await shell.openPath(dir);
    return {ok: !errMsg, extensionsDir: dir, error: errMsg || null};
});

ipcMain.handle('online-extensions:get-config', () => ({
    ok: true,
    config: getOnlineExtensionConfig(storage)
}));

ipcMain.handle('online-extensions:fetch-registry', async (event, registryUrl, locale) => {
    try {
        return await fetchOnlineRegistry(registryUrl, storage, locale);
    } catch (err) {
        return {
            ok: false,
            error: err.message,
            config: getOnlineExtensionConfig(storage),
            extensions: []
        };
    }
});

ipcMain.handle('online-extensions:install-entry', async (event, payload, locale) => {
    try {
        return await installOnlineExtension(payload, storage, locale);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('online-extensions:install-url', async (event, rawUrl, locale) => {
    try {
        return await installOrLoadFromUrl(rawUrl, storage, locale);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('online-extensions:remove-registry', (event, registryUrl) => ({
    ok: true,
    config: removeRegistryUrl(storage, registryUrl)
}));

ipcMain.handle('online-boards:get-config', () => ({
    ok: true,
    config: getOnlineBoardConfig(storage)
}));

ipcMain.handle('online-boards:sync-policy', async () => {
    try {
        const res = await fetchOnlineBoardsRegistry(null, storage, {
            timeoutMs: 6000,
            autoInstallDefaults: true
        });
        return {
            ok: Boolean(res && res.ok),
            policy: (res && res.policy) || getOnlineBoardConfig(storage).policy,
            boards: sanitizeBoardBuyUrls(listCustomBoards().boards)
        };
    } catch (err) {
        return {
            ok: false,
            policy: getOnlineBoardConfig(storage).policy,
            boards: sanitizeBoardBuyUrls(listCustomBoards().boards),
            error: err.message
        };
    }
});

ipcMain.handle('online-boards:fetch-registry', async (event, registryUrl) => {
    try {
        return await fetchOnlineBoardsRegistry(registryUrl, storage, {autoInstallDefaults: false});
    } catch (err) {
        return {
            ok: false,
            error: err.message,
            config: getOnlineBoardConfig(storage),
            policy: getOnlineBoardConfig(storage).policy,
            boards: []
        };
    }
});

ipcMain.handle('online-boards:install-entry', async (event, payload) => {
    try {
        return await installOnlineBoard(payload, storage);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('online-boards:install-url', async (event, rawUrl) => {
    try {
        return await installOrLoadBoardFromUrl(rawUrl, storage);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('online-boards:remove-registry', (event, registryUrl) => ({
    ok: true,
    config: removeBoardRegistryUrl(storage, registryUrl)
}));

ipcMain.handle('online-tutorials:get-config', () => ({
    ok: true,
    config: getSanitizedTutorialConfigForRenderer(storage)
}));

ipcMain.handle('online-tutorials:fetch-registry', async (event, registryUrl) => {
    try {
        if (typeof registryUrl === 'string' && registryUrl.trim()) {
            return await addUserTutorialRegistry(storage, registryUrl);
        }
        return await fetchAllOnlineTutorials(storage);
    } catch (err) {
        return {
            ok: false,
            error: err.message,
            config: getSanitizedTutorialConfigForRenderer(storage),
            tutorials: []
        };
    }
});

ipcMain.handle('online-tutorials:add-registry', async (event, registryUrl) => {
    try {
        return await addUserTutorialRegistry(storage, registryUrl);
    } catch (err) {
        return {
            ok: false,
            error: err.message,
            config: getSanitizedTutorialConfigForRenderer(storage),
            tutorials: []
        };
    }
});

ipcMain.handle('online-tutorials:remove-registry', (event, registryUrl) => {
    removeTutorialRegistryUrl(storage, registryUrl);
    return fetchAllOnlineTutorials(storage);
});

ipcMain.handle('online-tutorials:load-project', async (event, projectUrl, tutorialId) => {
    try {
        return await loadTutorialSampleProject(projectUrl, tutorialId);
    } catch (err) {
        return {
            ok: false,
            error: err.message
        };
    }
});

ipcMain.handle('online-tutorials:import-local', async () => {
    try {
        const parentWindow = BrowserWindow.getFocusedWindow() || _windows.main;
        const picked = await dialog.showOpenDialog(parentWindow, {
            title: 'Select tutorials.json to Test Locally',
            filters: [{name: 'Tutorial Manifest (tutorials.json)', extensions: ['json']}],
            properties: ['openFile']
        });
        if (picked.canceled || !picked.filePaths || picked.filePaths.length === 0) {
            return {ok: false, canceled: true};
        }
        return await importLocalTutorialsManifest(picked.filePaths[0]);
    } catch (err) {
        return {
            ok: false,
            error: err.message,
            tutorials: []
        };
    }
});

ipcMain.handle('custom-tutorials:list', async () => {
    try {
        const tutorials = await listCustomTutorials();
        return {
            ok: true,
            tutorials,
            directory: getCustomTutorialsDir()
        };
    } catch (err) {
        return {
            ok: false,
            error: err.message,
            tutorials: []
        };
    }
});

ipcMain.handle('custom-tutorials:get-sources', async (event, tutorialId) => {
    try {
        const tutorial = await getCustomTutorialSources(tutorialId);
        return {ok: true, tutorial};
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-tutorials:save', async (event, payload) => {
    try {
        return await saveCustomTutorial(payload);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-tutorials:detect-project-extensions', async (event, projectInput) => {
    try {
        const extensions = await extractProjectExtensionIds(projectInput);
        return {ok: true, extensions};
    } catch (err) {
        return {ok: false, error: err.message, extensions: []};
    }
});

ipcMain.handle('custom-tutorials:delete', async (event, tutorialId) => {
    try {
        return await deleteCustomTutorial(tutorialId);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-tutorials:import-archive', async () => {
    try {
        const parentWindow = BrowserWindow.getFocusedWindow() || _windows.main;
        const picked = await dialog.showOpenDialog(parentWindow, {
            title: 'Import MKEBlock Tutorial (.mket / .zip)',
            filters: [
                {name: 'MKEBlock Tutorial (*.mket, *.zip)', extensions: ['mket', 'zip']},
                {name: 'All Files', extensions: ['*']}
            ],
            properties: ['openFile']
        });
        if (picked.canceled || !picked.filePaths || picked.filePaths.length === 0) {
            return {ok: false, canceled: true};
        }
        return await importCustomTutorialFromArchive(picked.filePaths[0]);
    } catch (err) {
        return {
            ok: false,
            error: err.message,
            tutorials: []
        };
    }
});

ipcMain.handle('custom-tutorials:export-archive', async (event, payload) => {
    try {
        const opts = payload || {};
        const parentWindow = BrowserWindow.getFocusedWindow() || _windows.main;
        const safeName = String(opts.id || 'tutorial').replace(/[^a-zA-Z0-9._-]+/g, '-') || 'tutorial';
        const picked = await dialog.showSaveDialog(parentWindow, {
            title: 'Export Tutorial Package (.mket / .zip)',
            defaultPath: `${safeName}.mket`,
            filters: [
                {name: 'MKEBlock Tutorial (.mket)', extensions: ['mket']},
                {name: 'ZIP Archive (.zip)', extensions: ['zip']}
            ]
        });
        if (picked.canceled || !picked.filePath) {
            return {ok: false, canceled: true};
        }
        return await exportCustomTutorialToArchive(opts, picked.filePath);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-tutorials:pick-image', async () => {
    try {
        const parentWindow = BrowserWindow.getFocusedWindow() || _windows.main;
        const picked = await dialog.showOpenDialog(parentWindow, {
            title: 'Select Tutorial Image',
            filters: [{name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'svg', 'gif', 'webp']}],
            properties: ['openFile']
        });
        if (picked.canceled || !picked.filePaths || picked.filePaths.length === 0) {
            return {ok: false, canceled: true};
        }
        const dataUri = await readTutorialImageDataUri(picked.filePaths[0]);
        return {
            ok: true,
            filePath: picked.filePaths[0],
            dataUri
        };
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-tutorials:pick-images', async () => {
    try {
        const parentWindow = BrowserWindow.getFocusedWindow() || _windows.main;
        const picked = await dialog.showOpenDialog(parentWindow, {
            title: 'Select Multiple Images for Animation',
            filters: [{name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'svg', 'gif', 'webp']}],
            properties: ['openFile', 'multiSelections']
        });
        if (picked.canceled || !picked.filePaths || picked.filePaths.length === 0) {
            return {ok: false, canceled: true};
        }
        const images = [];
        const skipped = [];
        for (let i = 0; i < picked.filePaths.length; i++) {
            const filePath = picked.filePaths[i];
            try {
                const dataUri = await readTutorialImageDataUri(filePath);
                images.push({
                    filePath,
                    fileName: path.basename(filePath),
                    dataUri
                });
            } catch (fileErr) {
                skipped.push(`${path.basename(filePath)}: ${fileErr.message}`);
            }
        }
        return {
            ok: images.length > 0,
            images,
            skipped,
            error: images.length === 0 ? (skipped.join('; ') || 'No valid images selected.') : ''
        };
    } catch (err) {
        return {ok: false, error: err.message, images: []};
    }
});

ipcMain.handle('custom-tutorials:pick-project', async () => {
    try {
        const parentWindow = BrowserWindow.getFocusedWindow() || _windows.main;
        const picked = await dialog.showOpenDialog(parentWindow, {
            title: 'Select Sample Project (.mkeb / .ob / .sb3)',
            filters: [
                {name: 'MKEBlock Projects (*.mkeb, *.ob, *.sb3)', extensions: ['mkeb', 'ob', 'sb3']},
                {name: 'All Files', extensions: ['*']}
            ],
            properties: ['openFile']
        });
        if (picked.canceled || !picked.filePaths || picked.filePaths.length === 0) {
            return {ok: false, canceled: true};
        }
        const project = await readProjectFileAttachment(picked.filePaths[0]);
        return {
            ok: true,
            filePath: picked.filePaths[0],
            project
        };
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-tutorials:export-gif-file', async (event, payload) => {
    try {
        const opts = payload || {};
        const parentWindow = BrowserWindow.getFocusedWindow() || _windows.main;
        const safeName = String(opts.name || 'tutorial-animation')
            .replace(/[^a-zA-Z0-9._-]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'tutorial-animation';
        const picked = await dialog.showSaveDialog(parentWindow, {
            title: 'Save Animated GIF (.gif)',
            defaultPath: `${safeName}.gif`,
            filters: [{name: 'Animated GIF (.gif)', extensions: ['gif']}]
        });
        if (picked.canceled || !picked.filePath) {
            return {ok: false, canceled: true};
        }
        return await exportGifDataUriToFile(opts.gifDataUri, picked.filePath);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-gifs:list', async () => {
    try {
        const gifs = await listCustomGifs();
        return {ok: true, gifs};
    } catch (err) {
        return {ok: false, error: err.message, gifs: []};
    }
});

ipcMain.handle('custom-gifs:save', async (event, payload) => {
    try {
        return await saveCustomGif(payload);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('custom-gifs:delete', async (event, gifId) => {
    try {
        return await deleteCustomGif(gifId);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('block-export:save-file', async (event, payload) => {
    try {
        const opts = payload || {};
        const parentWindow = BrowserWindow.getFocusedWindow() || _windows.main;
        const result = await dialog.showSaveDialog(parentWindow, {
            defaultPath: opts.defaultName || 'blocks.svg',
            filters: Array.isArray(opts.filters) ? opts.filters : [{name: 'All Files', extensions: ['*']}]
        });
        if (result.canceled || !result.filePath) {
            return {ok: false, canceled: true};
        }
        const encoding = opts.encoding === 'base64' ? 'base64' : 'utf8';
        if (encoding === 'base64') {
            await fs.writeFile(result.filePath, Buffer.from(String(opts.data || ''), 'base64'));
        } else {
            await fs.writeFile(result.filePath, String(opts.data || ''), 'utf8');
        }
        return {ok: true, filePath: result.filePath};
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('addons:get-status', async () => {
    try {
        return await getAddonStatus(storage, version);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('addons:get-boot-payload', async () => {
    try {
        return await getBootRendererAddonPayload(storage, version);
    } catch (err) {
        return {active: false, error: err.message};
    }
});

ipcMain.handle('addons:confirm-healthy', () => ({
    ok: true,
    config: confirmAddonBootHealthy(storage)
}));

ipcMain.handle('addons:check-updates', async (event, registryUrl) => {
    try {
        return await checkAddonUpdates(registryUrl, storage, version);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('addons:install-update', async (event, registryUrl) => {
    try {
        return await installAddonUpdate(registryUrl, storage, version);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('addons:import-local', async () => {
    try {
        const parentWindow = BrowserWindow.getFocusedWindow() || _windows.main;
        const picked = await dialog.showOpenDialog(parentWindow, {
            title: 'Select addon-manifest.json or addon bundle (.js)',
            filters: [{name: 'Addon Manifest / Bundle', extensions: ['json', 'js']}],
            properties: ['openFile']
        });
        if (picked.canceled || !picked.filePaths || picked.filePaths.length === 0) {
            return {ok: false, canceled: true};
        }
        return await importLocalAddonFile(picked.filePaths[0], storage, version);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('addons:rollback', async (event, reason) => {
    try {
        return await rollbackAddonBundle(storage, reason || 'User requested rollback');
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('addons:clear', async () => {
    try {
        return await clearAddonBundle(storage);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('addons:set-enabled', (event, enabled) => ({
    ok: true,
    config: setAddonsEnabled(storage, enabled)
}));

ipcMain.handle('addons:remove-registry', (event, registryUrl) => ({
    ok: true,
    config: removeAddonRegistryUrl(storage, registryUrl)
}));

ipcMain.handle('addons:sync-silent', async () => {
    try {
        const res = await syncAddonSilent(storage, version);
        if (res && res.ok && res.updated && res.code && _windows.main && !_windows.main.isDestroyed()) {
            _windows.main.webContents.send('addons:hot-updated', {
                manifest: res.manifest || null,
                code: res.code,
                source: 'manual-sync'
            });
        }
        return res;
    } catch (err) {
        return {ok: false, updated: false, error: err.message};
    }
});

const resolveAddonRegistryUrl = (rawInput, defaultFile) => {
    const trimmed = String(rawInput || '').trim();
    if (!trimmed) {
        return '';
    }
    if (/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(trimmed)) {
        return `https://raw.githubusercontent.com/${trimmed}/main/${defaultFile}`;
    }
    return normalizeGitHubFileUrl(trimmed);
};

const applyRegistryDescriptor = (entry, defaultFile, applyFn, getCurrentFn) => {
    if (!entry) {
        return getCurrentFn(storage);
    }
    const items = [];
    if (typeof entry === 'string') {
        items.push({url: entry, activate: true});
    } else if (typeof entry === 'object') {
        if (Array.isArray(entry.extraUrls)) {
            entry.extraUrls.forEach(item => {
                if (typeof item === 'string') {
                    items.push({url: item, activate: false});
                } else if (item && item.url) {
                    items.push({url: item.url, name: item.name, activate: Boolean(item.activate)});
                }
            });
        }
        if (entry.url) {
            items.push({url: entry.url, name: entry.name, activate: entry.activate !== false});
        }
    }
    const prevActive = (getCurrentFn(storage) || {}).activeRegistryUrl;
    let updated = getCurrentFn(storage);
    items.forEach(item => {
        const resolvedUrl = resolveAddonRegistryUrl(item.url, defaultFile);
        if (resolvedUrl) {
            updated = applyFn(storage, resolvedUrl, item.name);
        }
    });
    const wantActivate = items.some(item => item.activate);
    if (!wantActivate && prevActive && prevActive !== (updated && updated.activeRegistryUrl)) {
        applyFn(storage, prevActive);
        updated = getCurrentFn(storage);
    }
    return updated;
};

ipcMain.handle('addons:get-registries', () => ({
    ok: true,
    extensions: getOnlineExtensionConfig(storage),
    boards: getOnlineBoardConfig(storage),
    tutorials: getOnlineTutorialConfig(storage)
}));

ipcMain.handle('addons:configure-registries', (event, payload = {}) => {
    try {
        const cfg = (payload && typeof payload === 'object') ? payload : {};
        const extensions = cfg.extensions ?
            applyRegistryDescriptor(
                cfg.extensions,
                'registry.json',
                addOrActivateRegistry,
                getOnlineExtensionConfig
            ) :
            getOnlineExtensionConfig(storage);
        const boards = cfg.boards ?
            applyRegistryDescriptor(
                cfg.boards,
                'boards.json',
                addOrActivateBoardRegistry,
                getOnlineBoardConfig
            ) :
            getOnlineBoardConfig(storage);
        const tutorials = cfg.tutorials ?
            applyRegistryDescriptor(
                cfg.tutorials,
                'tutorials.json',
                addOrActivateTutorialRegistry,
                getOnlineTutorialConfig
            ) :
            getOnlineTutorialConfig(storage);

        return {
            ok: true,
            extensions,
            boards,
            tutorials
        };
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

const sendFirmwareProgress = (sender, payload) => {
    try {
        if (sender && !sender.isDestroyed()) {
            sender.send('firmware:progress', payload);
        }
    } catch (err) {
        // Ignore progress emission if window already closed.
    }
};

ipcMain.handle('firmware:list-ports', async () => {
    try {
        const ports = await listSerialPorts();
        return {
            ok: true,
            ports,
            connectedPorts: desktopLink.getConnectedPorts()
        };
    } catch (err) {
        return {ok: false, error: err.message, ports: [], connectedPorts: []};
    }
});

ipcMain.handle('firmware:download', async (event, options = {}) => {
    try {
        return await downloadFirmwareToCache(options || {});
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('firmware:flash', async (event, options = {}) => {
    try {
        return await flashMicroPythonFirmware(
            options || {},
            desktopLink,
            progress => sendFirmwareProgress(event.sender, progress)
        );
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('firmware:abort', () => ({
    ok: true,
    aborted: abortFirmwareFlash()
}));

ipcMain.handle('app:open-external', async (event, rawUrl) => {
    try {
        const parsed = new URL(String(rawUrl || '').trim());
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return {ok: false, error: 'Only http/https URLs are allowed.'};
        }
        await shell.openExternal(parsed.toString());
        return {ok: true};
    } catch (err) {
        return {ok: false, error: err.message || 'Invalid URL'};
    }
});

ipcMain.handle('app:open-data-folder', async (event, target = 'userData') => {
    try {
        let dirPath = app.getPath('userData');
        if (target === 'extensions') {
            dirPath = getCustomExtensionsDir();
        } else if (target === 'boards') {
            dirPath = getCustomBoardsDir();
        }
        await fs.ensureDir(dirPath);
        const openResult = await shell.openPath(dirPath);
        if (openResult) {
            return {ok: false, error: openResult, path: dirPath};
        }
        return {ok: true, path: dirPath};
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('app:show-message-box', async (event, options = {}) => {
    try {
        const parentWindow = BrowserWindow.getFocusedWindow() || _windows.main;
        const allowedTypes = ['none', 'info', 'error', 'question', 'warning'];
        const dialogType = allowedTypes.includes(options.type) ? options.type : 'info';
        const buttons = Array.isArray(options.buttons) && options.buttons.length > 0 ?
            options.buttons.map(b => String(b)) :
            ['OK'];
        const msgOptions = {
            type: dialogType,
            title: String(options.title || productName),
            message: String(options.message || ''),
            buttons: buttons,
            defaultId: Number.isInteger(options.defaultId) ? options.defaultId : 0
        };
        if (options.detail) {
            msgOptions.detail = String(options.detail);
        }
        const res = await dialog.showMessageBox(parentWindow, msgOptions);
        return {ok: true, response: res.response};
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('app:get-system-summary', async () => {
    try {
        const [addonStatus, coreStatus] = await Promise.all([
            getAddonStatus(storage, version).catch(() => null),
            getArduinoCoreStatus().catch(() => null)
        ]);
        const installedCores = coreStatus && Array.isArray(coreStatus.installedCores) ?
            coreStatus.installedCores :
            [];
        return {
            ok: true,
            productName: productName,
            appVersion: version,
            platform: process.platform,
            arch: process.arch,
            electronVersion: process.versions.electron,
            userDataPath: app.getPath('userData'),
            extensionsDir: getCustomExtensionsDir(),
            boardsDir: getCustomBoardsDir(),
            addon: addonStatus && addonStatus.active ? {
                active: true,
                name: addonStatus.active.name,
                version: addonStatus.active.version,
                addonId: addonStatus.active.addonId,
                sha256: addonStatus.active.sha256 || ''
            } : {active: false},
            core: {
                installedCount: installedCores.length,
                installedCores: installedCores.map(c => ({
                    id: c.id || c.ID || '',
                    installed: c.installed || c.Installed || '',
                    name: c.name || c.Name || ''
                }))
            }
        };
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

const sendArduinoCoreProgress = (sender, action, payload) => {
    try {
        if (sender && !sender.isDestroyed()) {
            sender.send('arduino-core:progress', Object.assign({action}, payload));
        }
    } catch (err) {
        // Ignore progress emission if window already closed.
    }
};

ipcMain.handle('arduino-core:get-status', async () => {
    try {
        return await getArduinoCoreStatus(storage);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('arduino-core:add-url', async (event, rawUrl) => {
    try {
        return await addBoardManagerUrl(storage, rawUrl);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('arduino-core:remove-url', async (event, rawUrl) => {
    try {
        return await removeBoardManagerUrl(storage, rawUrl);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('arduino-core:update-index', async event => {
    try {
        return await updateCoreIndex(storage, {
            onOutput: chunk => sendArduinoCoreProgress(event.sender, 'update-index', chunk)
        });
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('arduino-core:search', async (event, query, autoUpdateIndex = false) => {
    try {
        return await searchCores(storage, query, {
            autoUpdateIndex: Boolean(autoUpdateIndex),
            onOutput: chunk => sendArduinoCoreProgress(event.sender, 'search', chunk)
        });
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('arduino-core:list-boards', async (event, filter) => {
    try {
        return await listCoreBoards(storage, filter);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('arduino-core:board-details', async (event, fqbn) => {
    try {
        return await getBoardDetails(storage, fqbn);
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('arduino-core:check-fqbn', (event, fqbn, explicitCoreId = '') => {
    try {
        return Object.assign({ok: true}, checkFqbnCoreAvailability(storage, fqbn, explicitCoreId));
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('arduino-core:ensure-board-core', async (event, descriptor) => {
    try {
        return await ensureBoardCoreInstalled(storage, descriptor || {}, {
            onOutput: chunk => sendArduinoCoreProgress(event.sender, 'ensure-core', chunk)
        });
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('arduino-core:install', async (event, coreId) => {
    try {
        return await installCore(storage, coreId, {
            onOutput: chunk => sendArduinoCoreProgress(event.sender, 'install', chunk)
        });
    } catch (err) {
        return {ok: false, error: err.message};
    }
});

ipcMain.handle('arduino-core:uninstall', async (event, coreId) => {
    try {
        return await uninstallCore(storage, coreId, {
            onOutput: chunk => sendArduinoCoreProgress(event.sender, 'uninstall', chunk)
        });
    } catch (err) {
        return {ok: false, error: err.message};
    }
});
