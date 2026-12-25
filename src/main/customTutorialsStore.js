import {app} from 'electron';
import fs from 'fs-extra';
import path from 'path';

import log from '../common/log';
import {
    imageBufferToDataUri,
    normalizeBilingualText,
    normalizeCodeLanguage,
    normalizeTags,
    normalizeTutorialPayload,
    packTutorialToMketBuffer,
    sanitizeAssetFileName,
    sanitizeTutorialId,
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

    const coverRef = manifest.image || manifest.img || '';
    const coverDataUri = await readLocalImageAsDataUri(tutorialDir, coverRef);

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
        const stepImgDataUri = await readLocalImageAsDataUri(tutorialDir, stepImgRef);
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
        const deckIds = normalizeTags(step.deckIds || step.nextTutorialIds);

        const runtimeStep = {
            title: stepTitle,
            description: stepDesc,
            image: stepImgDataUri || coverDataUri || '',
            code,
            codeLanguage,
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
            imageDataUri: stepImgDataUri,
            imageRelPath: stepImgRef,
            sampleProject: stepProjAttachment,
            deckIds
        });
    }

    const firstStepImg = runtimeSteps.find(s => Boolean(s.image));
    const displayImg = coverDataUri || (firstStepImg ? firstStepImg.image : '');
    const tags = normalizeTags(manifest.tags);

    const runtimeEntry = {
        id,
        name: normalizeBilingualText(manifest.name, id),
        description: normalizeBilingualText(manifest.description, ''),
        author: typeof manifest.author === 'string' && manifest.author.trim() ? manifest.author.trim() : 'MKEBlock',
        version: typeof manifest.version === 'string' && manifest.version.trim() ? manifest.version.trim() : '1.0.0',
        deviceId: typeof manifest.deviceId === 'string' ? manifest.deviceId.trim() : '',
        tags,
        img: displayImg,
        sampleProjectUrl: hasDefaultProj ? defaultProjPath : '',
        sampleProjectName: hasDefaultProj ? path.basename(defaultProjPath) : '',
        source: 'custom',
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
        imageDataUri: coverDataUri,
        imageRelPath: coverRef,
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
 * Import one or more tutorials from a local `.mket` or `.zip` archive into `<userData>/custom-tutorials`.
 * @param {string} archivePath - path to `.mket` or `.zip` file.
 * @param {string} [overrideRoot] - optional root directory override.
 * @returns {Promise.<{ok: boolean, importedCount: number, firstId: string, tutorials: Array.<object>}>} import summary.
 */
const importCustomTutorialFromArchive = async (archivePath, overrideRoot) => {
    const buffer = await fs.readFile(archivePath);
    const unpackedList = await unpackTutorialsFromArchiveBuffer(buffer);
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

export {
    deleteCustomTutorial,
    exportCustomTutorialToArchive,
    getCustomTutorialSources,
    getCustomTutorialsDir,
    importCustomTutorialFromArchive,
    listCustomTutorials,
    readProjectFileAttachment,
    saveCustomTutorial
};
