import {app} from 'electron';
import fs from 'fs-extra';
import path from 'path';

import log from '../common/log';
import {
    hydrateGifSource,
    hydrateLocalizedGifSource,
    imageBufferToDataUri,
    normalizeBilingualText,
    normalizeCodeLanguage,
    normalizeRequiredExtensions,
    normalizeTags,
    normalizeTutorialPayload,
    packTutorialToMketBuffer,
    parseImageDataUri,
    sanitizeAssetFileName,
    sanitizeTutorialId,
    serializeGifProjectToSource,
    serializeTutorialPackageAssets,
    unpackTutorialsFromArchiveBuffer
} from '../common/tutorialPackage';

/**
 * Get the user custom tutorials directory and ensure it exists.
 * @param {string} [overrideRoot] - optional base directory override (used in tests).
 * @returns {string} absolute path to custom-tutorials directory.
 */
const getCustomTutorialsDir = overrideRoot => {
    const dir = overrideRoot ?
        path.resolve(overrideRoot) :
        path.join(app.getPath('userData'), 'custom-tutorials');
    fs.ensureDirSync(dir);
    return dir;
};

/**
 * Get the user personal GIF template library directory and ensure it exists.
 * @param {string} [overrideRoot] - optional base directory override (used in tests).
 * @returns {string} absolute path to custom-gifs directory.
 */
const getCustomGifsDir = overrideRoot => {
    const dir = overrideRoot ?
        path.resolve(overrideRoot) :
        path.join(app.getPath('userData'), 'custom-gifs');
    fs.ensureDirSync(dir);
    return dir;
};

/**
 * Ensure a resolved child path stays inside a tutorial root directory.
 * @param {string} baseDir - trusted tutorial root directory.
 * @param {string} relativePath - relative asset path inside baseDir.
 * @returns {?string} safe resolved path or null if empty/unsafe.
 */
const resolveSafeTutorialPath = (baseDir, relativePath) => {
    if (!relativePath || typeof relativePath !== 'string') {
        return null;
    }
    const cleanRel = relativePath.trim();
    if (!cleanRel || /^https?:\/\//i.test(cleanRel) || cleanRel.startsWith('data:')) {
        return null;
    }
    const normalizedRoot = path.resolve(baseDir);
    const resolved = path.resolve(normalizedRoot, cleanRel);
    if (resolved !== normalizedRoot && !resolved.startsWith(`${normalizedRoot}${path.sep}`)) {
        return null;
    }
    return resolved;
};

/**
 * Read a local image inside a tutorial directory into a data URI.
 * @param {string} tutorialDir - tutorial root directory.
 * @param {string} ref - relative file path or existing data URI.
 * @returns {Promise.<string>} data URI or empty string.
 */
const readLocalImageAsDataUri = async (tutorialDir, ref) => {
    if (!ref || typeof ref !== 'string') {
        return '';
    }
    if (ref.startsWith('data:image/')) {
        return ref;
    }
    const safePath = resolveSafeTutorialPath(tutorialDir, ref);
    if (!safePath || !fs.existsSync(safePath)) {
        return '';
    }
    const buf = await fs.readFile(safePath);
    return imageBufferToDataUri(buf, safePath);
};

/**
 * Read a single custom tutorial directory into both runtime display and builder-source representations.
 * @param {string} tutorialDir - folder path containing `tutorial.json`.
 * @returns {Promise.<object>} runtime card metadata and hydrated builder payload.
 */
const readCustomTutorialDirectory = async tutorialDir => {
    const manifestPath = path.join(tutorialDir, 'tutorial.json');
    if (!fs.existsSync(manifestPath)) {
        throw new Error(`Missing tutorial.json in ${tutorialDir}`);
    }
    const manifest = await fs.readJson(manifestPath);
    const folderId = path.basename(tutorialDir);
    const id = sanitizeTutorialId(manifest.id || folderId);

    const readLocalizedDirImage = async refField => {
        if (refField && typeof refField === 'object' && !Array.isArray(refField)) {
            const dataUris = {};
            const relPaths = {};
            const langs = Object.keys(refField);
            for (let i = 0; i < langs.length; i++) {
                const lang = langs[i];
                const uri = await readLocalImageAsDataUri(tutorialDir, refField[lang]);
                if (uri) {
                    dataUris[lang] = uri;
                    relPaths[lang] = typeof refField[lang] === 'string' ? refField[lang].trim() : '';
                }
            }
            const firstUri = dataUris.en || dataUris.vi || Object.values(dataUris)[0] || '';
            const firstRel = relPaths.en || relPaths.vi || Object.values(relPaths)[0] || '';
            return {
                dataUri: firstUri,
                relPath: firstRel,
                localizedMap: Object.keys(dataUris).length > 0 ? dataUris : null,
                localizedRelMap: Object.keys(relPaths).length > 0 ? relPaths : null
            };
        }
        const uri = await readLocalImageAsDataUri(tutorialDir, refField);
        return {
            dataUri: uri,
            relPath: typeof refField === 'string' ? refField : '',
            localizedMap: null,
            localizedRelMap: null
        };
    };

    const coverRef = manifest.image || manifest.img || '';
    const coverImgRes = await readLocalizedDirImage(coverRef);
    const coverDataUri = coverImgRes.dataUri;
    const coverGifRes = await hydrateLocalizedGifSource(
        manifest.gifSource,
        ref => readLocalImageAsDataUri(tutorialDir, ref)
    );

    const defaultProjRef = manifest.sampleProject || manifest.sampleProjectUrl || '';
    const defaultProjPath = resolveSafeTutorialPath(tutorialDir, defaultProjRef);
    const hasDefaultProj = Boolean(defaultProjPath && fs.existsSync(defaultProjPath));

    let defaultProjAttachment = null;
    if (hasDefaultProj) {
        const buf = await fs.readFile(defaultProjPath);
        defaultProjAttachment = {
            fileName: path.basename(defaultProjPath),
            base64: buf.toString('base64'),
            relPath: defaultProjRef,
            localPath: defaultProjPath
        };
    }

    const rawSteps = Array.isArray(manifest.steps) ? manifest.steps : [];
    const runtimeSteps = [];
    const builderSteps = [];

    for (let i = 0; i < rawSteps.length; i++) {
        const step = rawSteps[i] || {};
        const stepTitle = normalizeBilingualText(step.title, `Step ${i + 1}`);
        const stepDesc = normalizeBilingualText(step.description, '');
        const stepImgRef = step.image || step.img || '';
        const stepImgRes = await readLocalizedDirImage(stepImgRef);
        const stepImgDataUri = stepImgRes.dataUri;
        const stepGifRes = await hydrateLocalizedGifSource(
            step.gifSource,
            ref => readLocalImageAsDataUri(tutorialDir, ref)
        );
        const stepProjRef = step.sampleProject || step.sampleProjectUrl || '';
        const stepProjPath = resolveSafeTutorialPath(tutorialDir, stepProjRef);
        const hasStepProj = Boolean(stepProjPath && fs.existsSync(stepProjPath));

        let stepProjAttachment = null;
        if (hasStepProj) {
            const buf = await fs.readFile(stepProjPath);
            stepProjAttachment = {
                fileName: path.basename(stepProjPath),
                base64: buf.toString('base64'),
                relPath: stepProjRef,
                localPath: stepProjPath
            };
        }

        const codeLanguage = normalizeCodeLanguage(step.codeLanguage);
        const code = typeof step.code === 'string' ? step.code : '';
        const blockOpcode = typeof step.blockOpcode === 'string' ? step.blockOpcode.trim() : '';
        const deckIds = normalizeTags(step.deckIds || step.nextTutorialIds);

        const runtimeStepImg = stepImgRes.localizedMap ||
            stepImgDataUri ||
            coverImgRes.localizedMap ||
            coverDataUri ||
            '';
        const runtimeStep = {
            title: stepTitle,
            description: stepDesc,
            image: runtimeStepImg,
            code,
            codeLanguage,
            blockOpcode,
            sampleProjectUrl: hasStepProj ? stepProjPath : '',
            sampleProjectName: hasStepProj ? path.basename(stepProjPath) : ''
        };
        if (deckIds.length > 0) {
            runtimeStep.deckIds = deckIds;
        }
        runtimeSteps.push(runtimeStep);

        builderSteps.push({
            title: stepTitle,
            description: stepDesc,
            code,
            codeLanguage,
            blockOpcode,
            imageDataUri: stepImgDataUri,
            imageRelPath: stepImgRes.relPath,
            localizedImages: stepImgRes.localizedMap,
            localizedImageRelPaths: stepImgRes.localizedRelMap,
            gifProject: stepGifRes.gifProject,
            localizedGifProjects: stepGifRes.localizedGifProjects,
            sampleProject: stepProjAttachment,
            deckIds
        });
    }

    const firstStepImg = runtimeSteps.find(s => Boolean(s.image));
    const displayImg = coverImgRes.localizedMap ||
        coverDataUri ||
        (firstStepImg ? firstStepImg.image : '');
    const tags = normalizeTags(manifest.tags);
    const requiredExtensions = normalizeRequiredExtensions(manifest.requiredExtensions);

    const runtimeEntry = {
        id,
        name: normalizeBilingualText(manifest.name, id),
        description: normalizeBilingualText(manifest.description, ''),
        author: typeof manifest.author === 'string' && manifest.author.trim() ? manifest.author.trim() : 'User',
        version: typeof manifest.version === 'string' && manifest.version.trim() ? manifest.version.trim() : '1.0.0',
        deviceId: typeof manifest.deviceId === 'string' ? manifest.deviceId.trim() : '',
        tags,
        requiredExtensions,
        img: displayImg,
        sampleProjectUrl: hasDefaultProj ? defaultProjPath : '',
        sampleProjectName: hasDefaultProj ? path.basename(defaultProjPath) : '',
        source: 'custom',
        developerOrigin: 'user',
        isCustom: true,
        isOnline: false,
        tutorialDir,
        steps: runtimeSteps
    };

    const builderPayload = {
        id,
        name: runtimeEntry.name,
        description: runtimeEntry.description,
        author: runtimeEntry.author,
        version: runtimeEntry.version,
        deviceId: runtimeEntry.deviceId,
        tags,
        requiredExtensions,
        imageDataUri: coverDataUri,
        imageRelPath: coverImgRes.relPath,
        localizedImages: coverImgRes.localizedMap,
        localizedImageRelPaths: coverImgRes.localizedRelMap,
        gifProject: coverGifRes.gifProject,
        localizedGifProjects: coverGifRes.localizedGifProjects,
        sampleProject: defaultProjAttachment,
        steps: builderSteps
    };

    return {runtimeEntry, builderPayload};
};

/**
 * List all saved custom tutorials from disk.
 * @param {string} [overrideRoot] - optional root directory override.
 * @returns {Promise.<Array.<object>>} array of runtime tutorial entries.
 */
const listCustomTutorials = async overrideRoot => {
    const rootDir = getCustomTutorialsDir(overrideRoot);
    const entries = await fs.readdir(rootDir);
    const results = [];
    for (let i = 0; i < entries.length; i++) {
        const fullPath = path.join(rootDir, entries[i]);
        try {
            const stat = await fs.stat(fullPath);
            if (!stat.isDirectory() || !fs.existsSync(path.join(fullPath, 'tutorial.json'))) {
                continue;
            }
            const loaded = await readCustomTutorialDirectory(fullPath);
            results.push(loaded.runtimeEntry);
        } catch (err) {
            log.warn(`Skipping invalid custom tutorial in ${fullPath}: ${err.message}`);
        }
    }
    results.sort((a, b) => {
        const nameA = (a.name && (a.name.vi || a.name.en)) || a.id;
        const nameB = (b.name && (b.name.vi || b.name.en)) || b.id;
        return nameA.localeCompare(nameB);
    });
    return results;
};

/**
 * Load full editable builder payload for a custom tutorial ID.
 * @param {string} tutorialId - saved tutorial ID.
 * @param {string} [overrideRoot] - optional root directory override.
 * @returns {Promise.<object>} hydrated tutorial payload for TutorialBuilderModal.
 */
const getCustomTutorialSources = async (tutorialId, overrideRoot) => {
    const rootDir = getCustomTutorialsDir(overrideRoot);
    const safeId = sanitizeTutorialId(tutorialId);
    const tutorialDir = path.join(rootDir, safeId);
    if (!fs.existsSync(path.join(tutorialDir, 'tutorial.json'))) {
        throw new Error(`Custom tutorial "${safeId}" does not exist.`);
    }
    const loaded = await readCustomTutorialDirectory(tutorialDir);
    return loaded.builderPayload;
};

/**
 * Persist a custom tutorial (manifest + `images/*` + `projects/*`) atomically into `<userData>/custom-tutorials/<id>`.
 * @param {object} rawPayload - tutorial builder payload.
 * @param {string} [overrideRoot] - optional root directory override.
 * @returns {Promise.<{ok: boolean, id: string, tutorialDir: string, tutorial: object}>} saved result.
 */
const saveCustomTutorial = async (rawPayload, overrideRoot) => {
    const normalized = normalizeTutorialPayload(rawPayload);
    const rootDir = getCustomTutorialsDir(overrideRoot);
    const targetDir = path.join(rootDir, normalized.id);
    const stagingDir = path.join(rootDir, `.__staging_${normalized.id}_${Date.now()}`);

    const {manifest, assets} = serializeTutorialPackageAssets(normalized);

    await fs.ensureDir(stagingDir);
    try {
        for (let i = 0; i < assets.length; i++) {
            const asset = assets[i];
            const outPath = resolveSafeTutorialPath(stagingDir, asset.relPath);
            if (outPath) {
                await fs.ensureDir(path.dirname(outPath));
                await fs.writeFile(outPath, asset.buffer);
            }
        }
        await fs.writeJson(path.join(stagingDir, 'tutorial.json'), manifest, {spaces: 2});

        await fs.remove(targetDir);
        await fs.move(stagingDir, targetDir, {overwrite: true});
    } catch (err) {
        await fs.remove(stagingDir).catch(() => {});
        throw err;
    }

    const loaded = await readCustomTutorialDirectory(targetDir);
    return {
        ok: true,
        id: normalized.id,
        tutorialDir: targetDir,
        tutorial: loaded.runtimeEntry
    };
};

/**
 * Delete a custom tutorial directory by ID.
 * @param {string} tutorialId - tutorial ID to remove.
 * @param {string} [overrideRoot] - optional root directory override.
 * @returns {Promise.<{ok: boolean}>} deletion result.
 */
const deleteCustomTutorial = async (tutorialId, overrideRoot) => {
    const rootDir = getCustomTutorialsDir(overrideRoot);
    const safeId = sanitizeTutorialId(tutorialId);
    const targetDir = path.join(rootDir, safeId);
    if (fs.existsSync(targetDir)) {
        await fs.remove(targetDir);
    }
    return {ok: true};
};

/**
 * Export a tutorial builder payload to a `.mket` or `.zip` archive on disk.
 * @param {object} rawPayload - tutorial builder payload.
 * @param {string} targetPath - destination `.mket` or `.zip` path.
 * @returns {Promise.<{ok: boolean, filePath: string, size: number}>} export summary.
 */
const exportCustomTutorialToArchive = async (rawPayload, targetPath) => {
    const buffer = await packTutorialToMketBuffer(rawPayload);
    await fs.ensureDir(path.dirname(targetPath));
    await fs.writeFile(targetPath, buffer);
    return {
        ok: true,
        filePath: targetPath,
        size: buffer.length
    };
};

/**
 * Import one or more tutorials from an in-memory `.mket` or `.zip` Buffer into `<userData>/custom-tutorials`.
 * @param {Buffer} zipBuffer - raw `.mket` or `.zip` bytes.
 * @param {string} [overrideRoot] - optional root directory override.
 * @returns {Promise.<{ok: boolean, importedCount: number, firstId: string, tutorials: Array.<object>}>} import summary.
 */
const importCustomTutorialFromBuffer = async (zipBuffer, overrideRoot) => {
    const unpackedList = await unpackTutorialsFromArchiveBuffer(zipBuffer);
    const savedEntries = [];
    for (let i = 0; i < unpackedList.length; i++) {
        const res = await saveCustomTutorial(unpackedList[i], overrideRoot);
        savedEntries.push(res.tutorial);
    }
    return {
        ok: true,
        importedCount: savedEntries.length,
        firstId: savedEntries[0] ? savedEntries[0].id : '',
        tutorials: savedEntries
    };
};

/**
 * Import one or more tutorials from a local `.mket` or `.zip` archive into `<userData>/custom-tutorials`.
 * @param {string} archivePath - path to `.mket` or `.zip` file.
 * @param {string} [overrideRoot] - optional root directory override.
 * @returns {Promise.<{ok: boolean, importedCount: number, firstId: string, tutorials: Array.<object>}>} import summary.
 */
const importCustomTutorialFromArchive = async (archivePath, overrideRoot) => {
    const buffer = await fs.readFile(archivePath);
    return importCustomTutorialFromBuffer(buffer, overrideRoot);
};

const MAX_TUTORIAL_IMAGE_BYTES = 15 * 1024 * 1024;

/**
 * Read a `.mkeb`, `.ob`, or `.sb3` project file from disk as a base64 attachment.
 * @param {string} projectPath - path to project file.
 * @returns {Promise.<{fileName: string, base64: string, size: number}>} project attachment payload.
 */
const readProjectFileAttachment = async projectPath => {
    const buffer = await fs.readFile(projectPath);
    const fileName = sanitizeAssetFileName(path.basename(projectPath), 'sample.mkeb');
    return {
        fileName,
        base64: buffer.toString('base64'),
        size: buffer.length
    };
};

/**
 * Read a tutorial image file (PNG, JPG, SVG, GIF, WebP) up to 15 MB as a Data URI.
 * Preserves animated GIF binary payloads without rasterizing.
 * @param {string} imagePath - path to image file on disk.
 * @returns {Promise.<string>} `data:image/...;base64,...` URI.
 */
const readTutorialImageDataUri = async imagePath => {
    if (!imagePath || !fs.existsSync(imagePath)) {
        throw new Error('Selected image file does not exist.');
    }
    const stat = await fs.stat(imagePath);
    if (stat.size > MAX_TUTORIAL_IMAGE_BYTES) {
        throw new Error('Tutorial image is too large (max 15 MB).');
    }
    const buffer = await fs.readFile(imagePath);
    return imageBufferToDataUri(buffer, imagePath);
};

/**
 * Write a `data:image/gif;base64,...` URI as a binary `.gif` file on disk.
 * @param {string} gifDataUri - generated GIF Data URI.
 * @param {string} targetPath - destination `.gif` file path.
 * @returns {Promise.<{ok: boolean, filePath: string, size: number}>} write result.
 */
const exportGifDataUriToFile = async (gifDataUri, targetPath) => {
    const parsed = parseImageDataUri(gifDataUri);
    if (!parsed || !parsed.buffer || parsed.buffer.length === 0) {
        throw new Error('Invalid GIF data URI.');
    }
    await fs.ensureDir(path.dirname(targetPath));
    await fs.writeFile(targetPath, parsed.buffer);
    return {
        ok: true,
        filePath: targetPath,
        size: parsed.buffer.length
    };
};

/**
 * List saved editable GIF templates from `<userData>/custom-gifs`.
 * @param {string} [overrideRoot] - optional root directory override (used in tests).
 * @returns {Promise.<Array.<object>>} array of hydrated GIF entries.
 */
const listCustomGifs = async overrideRoot => {
    const rootDir = getCustomGifsDir(overrideRoot);
    const entries = await fs.readdir(rootDir);
    const results = [];
    for (let i = 0; i < entries.length; i++) {
        const gifDir = path.join(rootDir, entries[i]);
        try {
            const metaPath = path.join(gifDir, 'gif.json');
            if (!fs.existsSync(metaPath)) {
                continue;
            }
            const meta = await fs.readJson(metaPath);
            const gifDataUri = await readLocalImageAsDataUri(gifDir, meta.preview || 'preview.gif');
            if (!gifDataUri) {
                continue;
            }
            const gifProject = await hydrateGifSource(
                meta.gifSource,
                ref => readLocalImageAsDataUri(gifDir, ref)
            );
            results.push({
                id: sanitizeTutorialId(meta.id || path.basename(gifDir)),
                name: String(meta.name || meta.id || path.basename(gifDir)),
                width: Number(meta.width) || 0,
                height: Number(meta.height) || 0,
                frameCount: Number(meta.frameCount) || 0,
                updatedAt: meta.updatedAt || '',
                gifDataUri,
                gifProject
            });
        } catch (err) {
            log.warn(`Skipping invalid custom GIF in ${gifDir}: ${err.message}`);
        }
    }
    results.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    return results;
};

/**
 * Save a generated GIF alongside its lossless source frames and mouse effects to `<userData>/custom-gifs`.
 * @param {object} rawPayload - `{id, name, width, height, frameCount, gifDataUri, gifProject}`.
 * @param {string} [overrideRoot] - optional root directory override (used in tests).
 * @returns {Promise.<{ok: boolean, entry: object}>} saved GIF entry.
 */
const saveCustomGif = async (rawPayload, overrideRoot) => {
    const payload = rawPayload && typeof rawPayload === 'object' ? rawPayload : {};
    const parsedGif = parseImageDataUri(payload.gifDataUri);
    if (!parsedGif || !parsedGif.buffer) {
        throw new Error('Missing generated GIF payload.');
    }
    const cleanName = String(payload.name || '').trim() || `GIF Animation ${new Date().toLocaleTimeString()}`;
    const id = sanitizeTutorialId(payload.id || `${cleanName}-${Date.now().toString(16)}`);
    const rootDir = getCustomGifsDir(overrideRoot);
    const targetDir = path.join(rootDir, id);
    const stagingDir = path.join(rootDir, `.__staging_gif_${id}_${Date.now()}`);

    const serialized = serializeGifProjectToSource(payload.gifProject, 'frames');
    const updatedAt = new Date().toISOString();

    await fs.ensureDir(stagingDir);
    try {
        await fs.writeFile(path.join(stagingDir, 'preview.gif'), parsedGif.buffer);
        if (serialized && Array.isArray(serialized.assets)) {
            for (let i = 0; i < serialized.assets.length; i++) {
                const asset = serialized.assets[i];
                const outPath = resolveSafeTutorialPath(stagingDir, asset.relPath);
                if (outPath) {
                    await fs.ensureDir(path.dirname(outPath));
                    await fs.writeFile(outPath, asset.buffer);
                }
            }
        }
        const meta = {
            id,
            name: cleanName,
            width: Number(payload.width) || 0,
            height: Number(payload.height) || 0,
            frameCount: Number(payload.frameCount) || 0,
            preview: 'preview.gif',
            gifSource: serialized ? serialized.gifSource : null,
            updatedAt
        };
        await fs.writeJson(path.join(stagingDir, 'gif.json'), meta, {spaces: 2});
        await fs.remove(targetDir);
        await fs.move(stagingDir, targetDir, {overwrite: true});
    } catch (err) {
        await fs.remove(stagingDir).catch(() => {});
        throw err;
    }

    const hydratedList = await listCustomGifs(overrideRoot);
    const saved = hydratedList.find(item => item.id === id) || null;
    return {ok: true, entry: saved};
};

/**
 * Delete a saved GIF preset from `<userData>/custom-gifs`.
 * @param {string} gifId - preset ID.
 * @param {string} [overrideRoot] - optional root directory override.
 * @returns {Promise.<{ok: boolean}>} deletion result.
 */
const deleteCustomGif = async (gifId, overrideRoot) => {
    const rootDir = getCustomGifsDir(overrideRoot);
    const safeId = sanitizeTutorialId(gifId);
    const targetDir = path.join(rootDir, safeId);
    if (fs.existsSync(targetDir)) {
        await fs.remove(targetDir);
    }
    return {ok: true};
};

export {
    deleteCustomGif,
    deleteCustomTutorial,
    exportCustomTutorialToArchive,
    exportGifDataUriToFile,
    getCustomGifsDir,
    getCustomTutorialSources,
    getCustomTutorialsDir,
    importCustomTutorialFromArchive,
    importCustomTutorialFromBuffer,
    listCustomGifs,
    listCustomTutorials,
    readProjectFileAttachment,
    readTutorialImageDataUri,
    saveCustomGif,
    saveCustomTutorial
};
