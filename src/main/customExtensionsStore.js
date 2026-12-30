import {app} from 'electron';
import formatMessage from 'format-message';
import fs from 'fs-extra';
import JSZip from 'jszip';
import path from 'path';
import vm from 'vm';

import log from '../common/log';
import {sanitizeExtensionId} from '../common/customExtensions';
import {convertMextZipToPayload, isMextArchive} from '../common/mextImporter';
import {imageFileToDataUri, parseImageDataUri} from './customBoardsStore';
import {importCustomTutorialFromBuffer} from './customTutorialsStore';

/**
 * Get the user custom extensions directory and ensure it exists.
 * @returns {string} absolute path to custom-extensions directory.
 */
const getCustomExtensionsDir = () => {
    const dir = path.join(app.getPath('userData'), 'custom-extensions');
    fs.ensureDirSync(dir);
    return dir;
};

/**
 * Ensure a resolved child path stays inside a base directory.
 * @param {string} baseDir - trusted root directory.
 * @param {string} relativePath - relative path inside baseDir.
 * @returns {string} safe resolved path.
 */
const resolveSafeChildPath = (baseDir, relativePath) => {
    const normalizedRoot = path.resolve(baseDir);
    const resolved = path.resolve(normalizedRoot, relativePath);
    if (resolved !== normalizedRoot && !resolved.startsWith(`${normalizedRoot}${path.sep}`)) {
        throw new Error(`Unsafe path outside extension directory: ${relativePath}`);
    }
    return resolved;
};

/**
 * Evaluate a CommonJS extension file in an isolated VM context so edits reload cleanly without require cache.
 * @param {string} filePath - absolute path to JS file.
 * @returns {*} exported module value.
 */
const evaluateExtensionModule = filePath => {
    const code = fs.readFileSync(filePath, 'utf8');
    const moduleObj = {exports: {}};
    const sandbox = {
        module: moduleObj,
        exports: moduleObj.exports,
        Buffer: Buffer,
        console: console,
        __filename: filePath,
        __dirname: path.dirname(filePath),
        require: id => {
            if (id.startsWith('.')) {
                const targetPath = resolveSafeChildPath(path.dirname(filePath), id);
                return evaluateExtensionModule(targetPath);
            }
            throw new Error(`Unsupported require("${id}") inside extension manifest.`);
        }
    };
    vm.runInNewContext(code, sandbox, {filename: filePath});
    return sandbox.module.exports;
};

/**
 * Build a `library.properties` string for an Arduino v1.5 library folder.
 * @param {string} libName - library name.
 * @returns {string} `library.properties` contents.
 */
const buildLibraryProperties = libName => [
    `name=${libName}`,
    `version=1.0.0`,
    `author=MKEBlock Custom Extension`,
    `maintainer=MKEBlock Custom Extension`,
    `sentence=Bundled library for ${libName}`,
    `paragraph=Bundled library for ${libName}`,
    `category=Other`,
    `url=https://makeredu.vn`,
    `architectures=*`,
    ``
].join('\n');

/**
 * Sync `<extDir>/lib` into an Arduino CLI v1.5 compatible `--libraries` directory `<extDir>/.arduino-libs`.
 * @param {string} extDir - extension directory.
 * @param {string} rawLibDir - raw `lib/` directory inside extDir.
 * @param {string} extensionId - extension identifier.
 * @param {?string} generatorRel - relative path to `generator.js` if present.
 * @returns {string} path to `.arduino-libs` directory ready for `arduino-cli --libraries`.
 */
const syncArduinoLibrariesDir = (extDir, rawLibDir, extensionId, generatorRel) => {
    const arduinoLibsDir = path.join(extDir, '.arduino-libs');
    fs.emptyDirSync(arduinoLibsDir);

    let generatorCode = '';
    if (generatorRel) {
        const genPath = resolveSafeChildPath(extDir, generatorRel);
        if (fs.existsSync(genPath)) {
            generatorCode = fs.readFileSync(genPath, 'utf8');
        }
    }

    const entries = fs.readdirSync(rawLibDir, {withFileTypes: true});
    const rootFiles = entries.filter(e => !e.isDirectory() && !/\.(py|mpy)$/i.test(e.name));
    const subDirs = entries.filter(e => e.isDirectory());

    if (rootFiles.length > 0) {
        const rootLibDir = path.join(arduinoLibsDir, extensionId);
        const rootSrcDir = path.join(rootLibDir, 'src');
        fs.ensureDirSync(rootSrcDir);
        rootFiles.forEach(fileEntry => {
            fs.copySync(
                path.join(rawLibDir, fileEntry.name),
                path.join(rootSrcDir, fileEntry.name),
                {overwrite: true}
            );
        });
        fs.writeFileSync(path.join(rootLibDir, 'library.properties'), buildLibraryProperties(extensionId), 'utf8');
    }

    subDirs.forEach(dirEntry => {
        const subName = dirEntry.name;
        const srcSubDir = path.join(rawLibDir, subName);
        const destLibDir = path.join(arduinoLibsDir, subName);

        if (fs.existsSync(path.join(srcSubDir, 'library.properties'))) {
            fs.copySync(srcSubDir, destLibDir, {overwrite: true});
            return;
        }

        if (fs.existsSync(path.join(srcSubDir, 'src'))) {
            fs.copySync(srcSubDir, destLibDir, {overwrite: true});
            fs.writeFileSync(path.join(destLibDir, 'library.properties'), buildLibraryProperties(subName), 'utf8');
            return;
        }

        const usesSubDirPrefix = generatorCode.indexOf(`${subName}/`) !== -1;
        const destSrcDir = usesSubDirPrefix ?
            path.join(destLibDir, 'src', subName) :
            path.join(destLibDir, 'src');
        fs.ensureDirSync(destSrcDir);
        fs.copySync(srcSubDir, destSrcDir, {overwrite: true});
        fs.writeFileSync(path.join(destLibDir, 'library.properties'), buildLibraryProperties(subName), 'utf8');
    });

    return arduinoLibsDir;
};

/**
 * Load and validate a single extension directory into a normalized descriptor.
 * @param {string} extDir - path to extension directory containing index.js.
 * @param {string} [locale] - active UI locale for translating index metadata.
 * @returns {object} normalized extension descriptor.
 */
const loadExtensionMetadataFromDir = (extDir, locale = 'en') => {
    const indexPath = path.join(extDir, 'index.js');
    if (!fs.existsSync(indexPath)) {
        throw new Error('Extension folder must contain an index.js file.');
    }

    const indexExport = evaluateExtensionModule(indexPath);
    if (typeof indexExport !== 'function') {
        throw new Error('Extension index.js must export a function (formatMessage => ({ ... })).');
    }

    const translationsCandidate = path.join(extDir, 'translations.js');
    let interfaceTranslations = {};
    if (fs.existsSync(translationsCandidate)) {
        try {
            const transExport = evaluateExtensionModule(translationsCandidate);
            if (transExport && typeof transExport.getInterfaceTranslations === 'function') {
                interfaceTranslations = transExport.getInterfaceTranslations() || {};
            }
        } catch (err) {
            log.warn(`Could not parse interface translations in ${translationsCandidate}: ${err.message}`);
        }
    }

    const extFormatMessage = formatMessage.namespace();
    extFormatMessage.setup({
        locale: locale || 'en',
        translations: interfaceTranslations
    });

    const content = indexExport(extFormatMessage);
    if (!content || typeof content !== 'object' || Array.isArray(content)) {
        throw new Error('Extension index.js function must return an object.');
    }

    const extensionId = sanitizeExtensionId(content.extensionId || path.basename(extDir));

    const resolveOptionalScript = relPath => {
        if (!relPath || typeof relPath !== 'string') {
            return null;
        }
        if (/^https?:\/\//i.test(relPath)) {
            return relPath;
        }
        const resolved = resolveSafeChildPath(extDir, relPath);
        return fs.existsSync(resolved) ? relPath : null;
    };

    const extTarget = String(content.target || '').toLowerCase() === 'sprite' ? 'sprite' : 'device';
    const mainRel = resolveOptionalScript(content.main || content.extension || 'extension.js');
    const blocksRel = resolveOptionalScript(content.blocks || 'blocks.js');
    const toolboxRel = resolveOptionalScript(content.toolbox || 'toolbox.js');
    const generatorRel = resolveOptionalScript(content.generator || 'generator.js');
    const translationsRel = resolveOptionalScript(content.translations || 'translations.js');

    if (extTarget === 'sprite') {
        if (!mainRel) {
            throw new Error(
                `Sprite extension "${extensionId}" must include a valid extension.js file.`
            );
        }
    } else if (!blocksRel || !toolboxRel) {
        throw new Error(
            `Extension "${extensionId}" must include valid blocks.js and toolbox.js files.`
        );
    }

    let resolvedIconURL = null;
    if (typeof content.iconURL === 'string' && content.iconURL.trim()) {
        const iconRef = content.iconURL.trim();
        if (iconRef.startsWith('data:') || /^https?:\/\//i.test(iconRef)) {
            resolvedIconURL = iconRef;
        } else {
            const iconPath = resolveSafeChildPath(extDir, iconRef);
            resolvedIconURL = imageFileToDataUri(iconPath);
        }
    }

    const supportDevice = extTarget === 'sprite' ?
        [] :
        (Array.isArray(content.supportDevice) && content.supportDevice.length > 0 ?
            content.supportDevice.slice() :
            ['*']);
    const isPythonOnly = extTarget === 'device' &&
        supportDevice.length > 0 &&
        supportDevice.every(d => /^(?:microPython|microbit)/i.test(String(d || '')));

    let resolvedLibrary = null;
    let rawLibraryDir = null;
    if (typeof content.library === 'string' && content.library.trim()) {
        const libCandidate = resolveSafeChildPath(extDir, content.library.trim());
        if (fs.existsSync(libCandidate)) {
            rawLibraryDir = libCandidate;
            resolvedLibrary = (extTarget === 'sprite' || isPythonOnly) ?
                libCandidate :
                syncArduinoLibrariesDir(extDir, libCandidate, extensionId, generatorRel);
        }
    }

    const tags = Array.isArray(content.tags) ?
        content.tags.map(tag => String(tag).toLowerCase()).filter(Boolean) :
        [];
    if (!tags.includes('custom')) {
        tags.push('custom');
    }

    let originMeta = null;
    const originMetaPath = path.join(extDir, '.mke-meta.json');
    if (fs.existsSync(originMetaPath)) {
        try {
            originMeta = fs.readJsonSync(originMetaPath);
        } catch (_) {
            originMeta = null;
        }
    }

    return {
        ...content,
        extensionId: extensionId,
        target: extTarget,
        main: mainRel,
        name: String(content.name || extensionId),
        description: String(content.description || ''),
        version: content.version ? String(content.version) : '0.0.1',
        author: content.author ? String(content.author) : '',
        learnMore: typeof content.learnMore === 'string' ? content.learnMore.trim() : '',
        helpLink: typeof content.helpLink === 'string' ? content.helpLink.trim() : '',
        tutorialId: typeof content.tutorialId === 'string' ? content.tutorialId.trim() : '',
        bundledTutorial: typeof content.bundledTutorial === 'string' ? content.bundledTutorial.trim() : '',
        blockHelp: (content.blockHelp && typeof content.blockHelp === 'object' && !Array.isArray(content.blockHelp)) ?
            content.blockHelp :
            null,
        buyUrl: String(content.buyUrl || content.buyLink || '').trim(),
        supportDevice: supportDevice,
        tags: tags,
        featured: content.featured !== false,
        disabled: false,
        iconURL: resolvedIconURL,
        rawIconRelPath: (typeof content.iconURL === 'string' && !content.iconURL.startsWith('data:')) ?
            content.iconURL : null,
        library: resolvedLibrary,
        rawLibraryDir: rawLibraryDir,
        blocks: blocksRel,
        generator: generatorRel,
        toolbox: toolboxRel,
        translations: translationsRel,
        isCustomExtension: true,
        developerOrigin: (originMeta && originMeta.developerOrigin) || '',
        sourceRegistryUrl: (originMeta && originMeta.sourceRegistryUrl) || '',
        extDir: extDir
    };
};

/**
 * List all user-installed custom extensions from `<userData>/custom-extensions`.
 * @param {string} [locale] - active UI locale.
 * @returns {{extensions: Array.<object>, extensionsDir: string}} list of normalized extensions.
 */
const listCustomExtensions = (locale = 'en') => {
    const extensionsDir = getCustomExtensionsDir();
    const entries = fs.readdirSync(extensionsDir, {withFileTypes: true})
        .filter(entry => entry.isDirectory())
        .map(entry => entry.name)
        .sort();

    const extensions = [];
    const seenIds = new Set();

    entries.forEach(dirName => {
        const extDir = path.join(extensionsDir, dirName);
        if (!fs.existsSync(path.join(extDir, 'index.js'))) {
            return;
        }
        try {
            const meta = loadExtensionMetadataFromDir(extDir, locale);
            if (!seenIds.has(meta.extensionId)) {
                seenIds.add(meta.extensionId);
                extensions.push(meta);
            }
        } catch (err) {
            log.warn(`Failed to load custom extension in ${extDir}: ${err.message}`);
        }
    });

    return {extensions, extensionsDir};
};

/**
 * Locate the directory on disk for a given custom extensionId.
 * @param {string} extensionId - extension identifier.
 * @returns {?string} directory path or null if not found.
 */
const findExtensionDirById = extensionId => {
    const safeId = sanitizeExtensionId(extensionId, '');
    const extensionsDir = getCustomExtensionsDir();
    const directDir = path.join(extensionsDir, safeId);
    if (fs.existsSync(path.join(directDir, 'index.js'))) {
        return directDir;
    }
    const {extensions} = listCustomExtensions('en');
    const found = extensions.find(item => item.extensionId === extensionId || item.extensionId === safeId);
    return found ? found.extDir : null;
};

/**
 * Read the runtime script contents for a custom extension.
 * @param {string} extensionId - extension identifier.
 * @param {string} [locale] - active UI locale.
 * @returns {{extension: object, scripts: {toolbox: string, blocks: string, translations: string, generator: string}}}
 * extension metadata and script source texts.
 */
const getCustomExtensionScripts = (extensionId, locale = 'en') => {
    const extDir = findExtensionDirById(extensionId);
    if (!extDir) {
        throw new Error(`Custom extension "${extensionId}" was not found on disk.`);
    }
    const meta = loadExtensionMetadataFromDir(extDir, locale);
    const readIfLocal = relPath => {
        if (!relPath || /^https?:\/\//i.test(relPath)) {
            return '';
        }
        const resolved = resolveSafeChildPath(extDir, relPath);
        return fs.existsSync(resolved) ? fs.readFileSync(resolved, 'utf8') : '';
    };

    return {
        extension: meta,
        scripts: {
            extension: readIfLocal(meta.main),
            toolbox: readIfLocal(meta.toolbox),
            blocks: readIfLocal(meta.blocks),
            translations: readIfLocal(meta.translations),
            generator: readIfLocal(meta.generator)
        }
    };
};

/**
 * Recursively collect text files under a directory as `{path, content}` entries.
 * @param {string} rootDir - directory to walk.
 * @param {string} [prefix] - relative path prefix.
 * @returns {Array.<{path: string, content: string}>} collected files.
 */
const readLibFilesRecursive = (rootDir, prefix = '') => {
    if (!rootDir || !fs.existsSync(rootDir)) {
        return [];
    }
    const entries = fs.readdirSync(rootDir, {withFileTypes: true});
    const collected = [];
    entries.forEach(entry => {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        const fullPath = path.join(rootDir, entry.name);
        if (entry.isDirectory()) {
            collected.push(...readLibFilesRecursive(fullPath, rel));
        } else {
            collected.push({
                path: rel,
                content: fs.readFileSync(fullPath, 'utf8')
            });
        }
    });
    return collected;
};

/**
 * Read all editable source files and metadata for a custom extension.
 * @param {string} extensionId - extension identifier.
 * @param {string} [locale] - active UI locale.
 * @returns {object} editable sources, optional builderProject, and libFiles.
 */
const getCustomExtensionSources = (extensionId, locale = 'en') => {
    const extDir = findExtensionDirById(extensionId);
    if (!extDir) {
        throw new Error(`Custom extension "${extensionId}" was not found on disk.`);
    }
    const meta = loadExtensionMetadataFromDir(extDir, locale);
    const readFileOrEmpty = relPath => {
        if (!relPath) {
            return '';
        }
        const resolved = resolveSafeChildPath(extDir, relPath);
        return fs.existsSync(resolved) ? fs.readFileSync(resolved, 'utf8') : '';
    };

    let builderProject = null;
    const builderJsonPath = path.join(extDir, 'builder.json');
    if (fs.existsSync(builderJsonPath)) {
        try {
            builderProject = fs.readJsonSync(builderJsonPath);
        } catch (err) {
            log.warn(`Failed to parse builder.json in ${extDir}: ${err.message}`);
        }
    }

    const libDir = meta.rawLibraryDir || path.join(extDir, 'lib');
    const libFiles = fs.existsSync(libDir) ? readLibFilesRecursive(libDir) : [];

    return {
        extension: meta,
        builderProject: builderProject,
        libFiles: libFiles,
        files: {
            indexJs: readFileOrEmpty('index.js'),
            extensionJs: readFileOrEmpty(meta.main || 'extension.js'),
            blocksJs: readFileOrEmpty(meta.blocks || 'blocks.js'),
            generatorJs: readFileOrEmpty(meta.generator || 'generator.js'),
            toolboxJs: readFileOrEmpty(meta.toolbox || 'toolbox.js'),
            translationsJs: readFileOrEmpty(meta.translations || 'translations.js')
        }
    };
};

/**
 * Install an extension directory into `<userData>/custom-extensions/<extensionId>`.
 * @param {string} sourceDir - directory containing index.js and extension assets.
 * @param {string} [locale] - active UI locale.
 * @returns {{ok: boolean, imported: Array.<object>, extensions: Array.<object>, extensionsDir: string}}
 * install result with updated extension list.
 */
const importCustomExtensionFromFolder = (sourceDir, locale = 'en') => {
    if (!sourceDir || !fs.existsSync(sourceDir)) {
        throw new Error('Selected extension folder does not exist.');
    }
    const meta = loadExtensionMetadataFromDir(sourceDir, locale);
    const extensionsDir = getCustomExtensionsDir();
    const targetDir = resolveSafeChildPath(extensionsDir, meta.extensionId);

    if (path.resolve(sourceDir) !== path.resolve(targetDir)) {
        fs.emptyDirSync(targetDir);
        fs.copySync(sourceDir, targetDir, {overwrite: true});
    }

    const installedMeta = loadExtensionMetadataFromDir(targetDir, locale);
    const listResult = listCustomExtensions(locale);
    return {
        ok: true,
        imported: [installedMeta],
        extensions: listResult.extensions,
        extensionsDir: listResult.extensionsDir
    };
};

const sanitizeAssetFileNameSafe = (rawName, fallback) => {
    const base = path.posix.basename(String(rawName || '').replace(/\\/g, '/'));
    const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
    return cleaned || fallback;
};

/**
 * Find and auto-install any bundled `.mket` tutorial packages located inside imported extension directories.
 * @param {Array.<string>} extDirs - list of extension root directories on disk.
 * @returns {Promise.<Array.<object>>} array of installed tutorial metadata objects.
 */
const installBundledTutorialsFromExtensionDirs = async (extDirs = []) => {
    const installedTutorials = [];
    const seenIds = new Set();
    for (const dir of extDirs) {
        if (!dir || !fs.existsSync(dir)) {
            continue;
        }
        const entries = fs.readdirSync(dir, {withFileTypes: true});
        const mketFiles = entries
            .filter(entry => entry.isFile() && /\.mket$/i.test(entry.name))
            .map(entry => path.join(dir, entry.name));
        for (const mketPath of mketFiles) {
            try {
                const buf = fs.readFileSync(mketPath);
                const res = await importCustomTutorialFromBuffer(buf);
                (res.tutorials || []).forEach(tut => {
                    if (tut && !seenIds.has(tut.id)) {
                        seenIds.add(tut.id);
                        installedTutorials.push(tut);
                    }
                });
            } catch (err) {
                log.warn(`Failed installing bundled tutorial "${mketPath}": ${err.message}`);
            }
        }
    }
    return installedTutorials;
};

/**
 * Write custom extension files into a target directory (used for both saving and zip export).
 * @param {string} targetDir - destination folder.
 * @param {object} payload - extension payload with files, iconDataUri, iconRelPath, librarySourceDir.
 */
const writeExtensionPayloadToDir = (targetDir, payload) => {
    const {
        extensionId,
        files,
        builderProject,
        libFiles,
        iconDataUri,
        iconRelPath,
        librarySourceDir,
        preserveExistingDir
    } = payload;

    const safeId = sanitizeExtensionId(extensionId);
    if (preserveExistingDir && fs.existsSync(preserveExistingDir) &&
        path.resolve(preserveExistingDir) !== path.resolve(targetDir)) {
        fs.copySync(preserveExistingDir, targetDir, {overwrite: true});
    }

    fs.ensureDirSync(targetDir);
    fs.writeFileSync(path.join(targetDir, 'index.js'), files.indexJs || '', 'utf8');
    if (typeof files.extensionJs === 'string' && files.extensionJs.trim()) {
        fs.writeFileSync(path.join(targetDir, 'extension.js'), files.extensionJs, 'utf8');
    } else {
        fs.removeSync(path.join(targetDir, 'extension.js'));
    }
    if (files.blocksJs || files.generatorJs || files.toolboxJs) {
        fs.writeFileSync(path.join(targetDir, 'blocks.js'), files.blocksJs || '', 'utf8');
        fs.writeFileSync(path.join(targetDir, 'generator.js'), files.generatorJs || '', 'utf8');
        fs.writeFileSync(path.join(targetDir, 'toolbox.js'), files.toolboxJs || '', 'utf8');
    } else {
        fs.removeSync(path.join(targetDir, 'blocks.js'));
        fs.removeSync(path.join(targetDir, 'generator.js'));
        fs.removeSync(path.join(targetDir, 'toolbox.js'));
    }
    fs.writeFileSync(path.join(targetDir, 'translations.js'), files.translationsJs || '', 'utf8');

    if (builderProject && typeof builderProject === 'object') {
        fs.writeJsonSync(path.join(targetDir, 'builder.json'), builderProject, {spaces: 2});
    }

    if (iconDataUri) {
        const parsedIcon = parseImageDataUri(iconDataUri);
        if (parsedIcon) {
            const relIcon = iconRelPath || `assets/${safeId}${parsedIcon.ext}`;
            const iconDest = resolveSafeChildPath(targetDir, relIcon);
            fs.ensureDirSync(path.dirname(iconDest));
            fs.writeFileSync(iconDest, parsedIcon.buffer);
        }
    }

    if (Array.isArray(libFiles)) {
        const libDest = path.join(targetDir, 'lib');
        if (libFiles.length === 0) {
            fs.removeSync(libDest);
        } else {
            fs.emptyDirSync(libDest);
            libFiles.forEach(item => {
                if (!item || !item.path) {
                    return;
                }
                const cleanRel = String(item.path).replace(/\\/g, '/')
                    .replace(/^\/+/, '');
                const fileDest = resolveSafeChildPath(libDest, cleanRel);
                fs.ensureDirSync(path.dirname(fileDest));
                fs.writeFileSync(fileDest, item.content || '', 'utf8');
            });
        }
    } else if (librarySourceDir && fs.existsSync(librarySourceDir)) {
        const libDest = path.join(targetDir, 'lib');
        if (path.resolve(librarySourceDir) !== path.resolve(libDest)) {
            fs.emptyDirSync(libDest);
            fs.copySync(librarySourceDir, libDest, {overwrite: true});
        }
    }
};

/**
 * Save a user-created or edited custom extension to `<userData>/custom-extensions/<extensionId>`.
 * @param {object} payload - extension metadata and source files.
 * @param {string} [locale] - active UI locale.
 * @returns {{ok: boolean, extension: object, extensions: Array.<object>, extensionsDir: string}}
 * save result with updated extension list.
 */
const saveCustomExtension = (payload, locale = 'en') => {
    if (!payload || !payload.files) {
        throw new Error('Extension payload is missing source files.');
    }

    const safeId = sanitizeExtensionId(payload.extensionId);
    const stagingDir = path.join(
        app.getPath('temp'),
        `openblock-ext-save-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 8)}`
    );

    try {
        const existingDir = payload.originalExtensionId ? findExtensionDirById(payload.originalExtensionId) : null;
        writeExtensionPayloadToDir(stagingDir, {
            ...payload,
            extensionId: safeId,
            preserveExistingDir: existingDir
        });

        const validatedMeta = loadExtensionMetadataFromDir(stagingDir, locale);
        const extensionsDir = getCustomExtensionsDir();
        const finalId = validatedMeta.extensionId;
        const targetDir = resolveSafeChildPath(extensionsDir, finalId);

        fs.emptyDirSync(targetDir);
        fs.copySync(stagingDir, targetDir, {overwrite: true});

        if (payload.originalExtensionId && payload.originalExtensionId !== finalId && existingDir &&
            fs.existsSync(existingDir)) {
            fs.removeSync(existingDir);
        }

        const savedMeta = loadExtensionMetadataFromDir(targetDir, locale);
        const listResult = listCustomExtensions(locale);
        return {
            ok: true,
            extension: savedMeta,
            extensions: listResult.extensions,
            extensionsDir: listResult.extensionsDir
        };
    } finally {
        fs.removeSync(stagingDir);
    }
};

/**
 * Import one or more extensions from a `.zip` or `.mext` package.
 * @param {string} zipPath - path to `.zip` archive.
 * @param {string} [locale] - active UI locale.
 * @returns {Promise<{ok: boolean, imported: Array.<object>, extensions: Array.<object>, extensionsDir: string}>}
 * promise resolving with imported extensions.
 */
const importCustomExtensionFromZip = async (zipPath, locale = 'en') => {
    const buffer = fs.readFileSync(zipPath);
    const zip = await JSZip.loadAsync(buffer);

    if (isMextArchive(zip)) {
        const payload = await convertMextZipToPayload(zip);
        const saveRes = saveCustomExtension(payload, locale);
        return {
            ok: true,
            imported: [saveRes.extension],
            extensions: saveRes.extensions,
            extensionsDir: saveRes.extensionsDir
        };
    }

    const fileEntries = Object.values(zip.files).filter(entry => {
        if (entry.dir) {
            return false;
        }
        const norm = entry.name.replace(/\\/g, '/');
        if (norm.startsWith('__MACOSX/') || path.posix.basename(norm) === '.DS_Store') {
            return false;
        }
        return true;
    });

    const indexEntries = fileEntries.filter(entry => {
        const norm = entry.name.replace(/\\/g, '/');
        const parts = norm.split('/').filter(Boolean);
        if (parts[parts.length - 1] !== 'index.js') {
            return false;
        }
        return !parts.includes('node_modules') && !parts.includes('lib');
    });

    if (indexEntries.length === 0) {
        throw new Error('The zip archive does not contain an MKEBlock extension index.js file.');
    }

    const minDepth = Math.min(...indexEntries.map(entry => {
        const parts = entry.name.replace(/\\/g, '/')
            .split('/')
            .filter(Boolean);
        return parts.length - 1;
    }));

    const rootPrefixes = Array.from(new Set(
        indexEntries
            .filter(entry => entry.name.replace(/\\/g, '/')
                .split('/')
                .filter(Boolean).length - 1 === minDepth)
            .map(entry => {
                const parts = entry.name.replace(/\\/g, '/')
                    .split('/')
                    .filter(Boolean);
                parts.pop();
                return parts.length > 0 ? `${parts.join('/')}/` : '';
            })
    ));

    const stagingRoot = path.join(
        app.getPath('temp'),
        `openblock-ext-import-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 8)}`
    );

    try {
        fs.ensureDirSync(stagingRoot);
        for (const entry of fileEntries) {
            const norm = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
            const destPath = resolveSafeChildPath(stagingRoot, norm);
            fs.ensureDirSync(path.dirname(destPath));
            const content = await entry.async('nodebuffer');
            fs.writeFileSync(destPath, content);
        }

        const imported = [];
        for (const prefix of rootPrefixes) {
            const candidateDir = prefix ? resolveSafeChildPath(stagingRoot, prefix) : stagingRoot;
            const res = importCustomExtensionFromFolder(candidateDir, locale);
            imported.push(...res.imported);
        }

        const importedTutorials = await installBundledTutorialsFromExtensionDirs(
            imported.map(item => item && item.extDir).filter(Boolean)
        );
        // Also check top-level `.mket` files inside the zip archive if placed alongside extension folder
        const mketEntries = fileEntries.filter(entry => /\.mket$/i.test(entry.name));
        const seenTutIds = new Set(importedTutorials.map(t => t.id));
        for (const mketEntry of mketEntries) {
            try {
                const mketBuf = await mketEntry.async('nodebuffer');
                const tutRes = await importCustomTutorialFromBuffer(mketBuf);
                (tutRes.tutorials || []).forEach(t => {
                    if (t && !seenTutIds.has(t.id)) {
                        seenTutIds.add(t.id);
                        importedTutorials.push(t);
                    }
                });
            } catch (err) {
                log.warn(`Skipped invalid bundled tutorial "${mketEntry.name}": ${err.message}`);
            }
        }

        const listResult = listCustomExtensions(locale);
        return {
            ok: true,
            imported: imported,
            importedTutorials: importedTutorials,
            extensions: listResult.extensions,
            extensionsDir: listResult.extensionsDir
        };
    } finally {
        fs.removeSync(stagingRoot);
    }
};

/**
 * Import a custom extension from a `.zip` file or an `index.js` manifest inside an extension folder.
 * @param {string} filePath - selected file path.
 * @param {string} [locale] - active UI locale.
 * @returns {Promise<{ok: boolean, imported: Array.<object>, extensions: Array.<object>, extensionsDir: string}>}
 * promise resolving with imported extensions.
 */
const importCustomExtensionFromFile = (filePath, locale = 'en') => {
    const extName = path.extname(filePath).toLowerCase();
    if (extName === '.zip' || extName === '.mext') {
        return importCustomExtensionFromZip(filePath, locale);
    }
    if (path.basename(filePath).toLowerCase() === 'index.js') {
        return Promise.resolve(importCustomExtensionFromFolder(path.dirname(filePath), locale));
    }
    return Promise.reject(
        new Error('Please select a .zip / .mext extension archive or index.js inside an extension folder.')
    );
};

/**
 * Recursively add all files from a directory into a JSZip folder.
 * @param {JSZip} zipFolder - target JSZip folder instance.
 * @param {string} dirPath - source directory path.
 */
const addDirectoryToZip = (zipFolder, dirPath) => {
    const entries = fs.readdirSync(dirPath, {withFileTypes: true});
    entries.forEach(entry => {
        if (entry.name === '.arduino-libs') {
            return;
        }
        const fullPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
            addDirectoryToZip(zipFolder.folder(entry.name), fullPath);
        } else {
            zipFolder.file(entry.name, fs.readFileSync(fullPath));
        }
    });
};

/**
 * Export either a saved extension (by ID) or current editor files to a `.zip` file.
 * @param {object} payload - `{extensionId}` or full editor payload `{extensionId, files, iconDataUri, ...}`.
 * @param {string} targetZipPath - destination `.zip` file path.
 * @returns {Promise<{ok: boolean, filePath: string}>} promise resolving with exported zip path.
 */
const exportCustomExtensionToZip = async (payload, targetZipPath) => {
    const zip = new JSZip();
    const safeId = sanitizeExtensionId(payload && payload.extensionId);
    const rootFolder = zip.folder(safeId);

    if (payload && payload.files) {
        const stagingDir = path.join(
            app.getPath('temp'),
            `openblock-ext-export-${Date.now()}-${Math.random()
                .toString(36)
                .slice(2, 8)}`
        );
        try {
            const existingDir = payload.originalExtensionId ? findExtensionDirById(payload.originalExtensionId) : null;
            writeExtensionPayloadToDir(stagingDir, {
                ...payload,
                extensionId: safeId,
                preserveExistingDir: existingDir
            });
            loadExtensionMetadataFromDir(stagingDir, 'en');
            addDirectoryToZip(rootFolder, stagingDir);
        } finally {
            fs.removeSync(stagingDir);
        }
    } else {
        const extDir = findExtensionDirById(safeId);
        if (!extDir) {
            throw new Error(`Custom extension "${safeId}" was not found.`);
        }
        addDirectoryToZip(rootFolder, extDir);
    }

    if (payload && payload.bundledTutorialBuffer) {
        const fileName = sanitizeAssetFileNameSafe(payload.bundledTutorialName || 'tutorial.mket', 'tutorial.mket');
        rootFolder.file(fileName, payload.bundledTutorialBuffer);
    }

    const zipBuffer = await zip.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'});
    fs.writeFileSync(targetZipPath, zipBuffer);
    return {ok: true, filePath: targetZipPath};
};

/**
 * Delete a user-installed custom extension by ID.
 * @param {string} extensionId - extension identifier.
 * @param {string} [locale] - active UI locale.
 * @returns {{ok: boolean, extensions: Array.<object>, extensionsDir: string}}
 * delete result with updated extension list.
 */
/**
 * Persist provenance metadata (official vs third-party registry URL) inside an extension directory.
 * @param {string} extDir - extension directory on disk.
 * @param {object} meta - `{developerOrigin, sourceRegistryUrl}`.
 */
const saveExtensionOriginMetadata = (extDir, meta) => {
    if (!extDir || !fs.existsSync(extDir)) {
        return;
    }
    const metaPath = path.join(extDir, '.mke-meta.json');
    fs.writeJsonSync(metaPath, {
        developerOrigin: (meta && meta.developerOrigin) || 'third-party',
        sourceRegistryUrl: (meta && meta.sourceRegistryUrl) || ''
    }, {spaces: 2});
};

const deleteCustomExtension = (extensionId, locale = 'en') => {
    const extDir = findExtensionDirById(extensionId);
    if (extDir) {
        const root = path.resolve(getCustomExtensionsDir());
        const resolved = path.resolve(extDir);
        if (resolved.startsWith(`${root}${path.sep}`)) {
            fs.removeSync(resolved);
        }
    }
    const listResult = listCustomExtensions(locale);
    return {
        ok: true,
        extensions: listResult.extensions,
        extensionsDir: listResult.extensionsDir
    };
};

export {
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
    saveCustomExtension,
    saveExtensionOriginMetadata
};
