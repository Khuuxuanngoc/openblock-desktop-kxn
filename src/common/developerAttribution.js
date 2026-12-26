const OFFICIAL_DEVELOPER_NAME = 'MKE developer';
const USER_DEVELOPER_NAME = 'User';

const OFFICIAL_GITHUB_REPOS = new Set([
    'makereduvn/mkeblock-extensions',
    'khuuxuanngoc/myblockboard',
    'khuuxuanngoc/myblocktutorial',
    'khuuxuanngoc/myblockaddon',
    'khuuxuanngoc/myblockexcore'
]);

const MKE_AUTHOR_PATTERN = /^(maker\s*edu(\s*vn)?|mkeblock|mke\s*developer|mke)$/i;
const SCRATCH_BUILTIN_EXT_IDS = new Set([
    'music',
    'pen',
    'videoSensing',
    'text2speech',
    'translate',
    'makeymakey'
]);

const KIND_LABELS = {
    extension: {en: 'extension', vi: 'Tiện ích mở rộng'},
    device: {en: 'board', vi: 'Board mạch'},
    tutorial: {en: 'tutorial', vi: 'Bài hướng dẫn'}
};

/**
 * Extract `owner/repo` from a GitHub web/raw URL or `owner/repo` shorthand.
 * @param {string} rawInput - registry URL or repo slug.
 * @returns {string} clean `owner/repo` string or empty string.
 */
const extractRepoShortLabel = rawInput => {
    const clean = String(rawInput || '').trim();
    if (!clean) {
        return '';
    }
    const shortMatch = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(clean);
    if (shortMatch) {
        return shortMatch[1].replace(/\.git$/i, '');
    }
    const ghMatch = /^https?:\/\/(?:raw\.githubusercontent\.com|github\.com)\/([^/]+)\/([^/]+)/i.exec(clean);
    if (ghMatch) {
        return `${ghMatch[1]}/${ghMatch[2].replace(/\.git$/i, '')}`;
    }
    return '';
};

/**
 * Check whether a URL or shorthand points to one of the official MKE repositories.
 * @param {string} rawUrl - registry URL or `owner/repo` string.
 * @returns {boolean} true if official MKE repository.
 */
const isOfficialRegistryUrl = rawUrl => {
    const repo = extractRepoShortLabel(rawUrl).toLowerCase();
    return Boolean(repo && OFFICIAL_GITHUB_REPOS.has(repo));
};

/**
 * Resolve developer provenance (`official` | `upstream` | `user` | `third-party`), display name, and tooltip.
 * Preserves original OpenBlock / Scratch author metadata on upstream built-in items.
 * @param {?object} item - extension, board, or tutorial metadata object.
 * @param {'extension'|'device'|'tutorial'} [kind] - item category.
 * @param {string} [locale] - active UI locale (`'vi'`, `'en'`, etc.).
 * @returns {{origin: string, displayAuthor: string, tooltipText: string, repoLabel: string}} resolved attribution.
 */
const resolveDeveloperAttribution = (item, kind = 'extension', locale = 'en') => {
    const data = item && typeof item === 'object' ? item : {};
    const repoSource = String(data.sourceRegistryUrl || data.registryUrl || '').trim();
    const repoLabel = extractRepoShortLabel(repoSource);
    const isVi = /^vi/i.test(String(locale || ''));

    const rawAuthor = String(data.author || '').trim();
    const rawManufactor = String(data.manufactor || '').trim();
    const effectiveRaw = rawAuthor || (kind === 'device' ? rawManufactor : '');
    const isMkeExplicit = MKE_AUTHOR_PATTERN.test(effectiveRaw) ||
        Boolean(data.isBuiltInCustom);

    let origin = '';
    if (data.isBuiltInCustom) {
        origin = 'official';
    } else if (
        data.developerOrigin === 'official' ||
        data.developerOrigin === 'user' ||
        data.developerOrigin === 'third-party'
    ) {
        origin = data.developerOrigin;
    } else if (repoSource) {
        origin = isOfficialRegistryUrl(repoSource) ? 'official' : 'third-party';
    } else if (
        data.isCustomExtension ||
        data.isCustomBoard ||
        data.isCustom ||
        data.source === 'custom'
    ) {
        // Local custom / locally imported items are never trusted as official MKE even if JSON claims MakeEdu.
        origin = 'user';
    } else if (isMkeExplicit) {
        origin = 'official';
    } else {
        origin = 'upstream';
    }

    let displayAuthor = '';
    if (origin === 'official') {
        displayAuthor = OFFICIAL_DEVELOPER_NAME;
    } else if (origin === 'user') {
        // Force 'User' for any local Builder save or local file import (Layer A trust boundary).
        displayAuthor = USER_DEVELOPER_NAME;
    } else if (origin === 'third-party') {
        displayAuthor = (effectiveRaw && !MKE_AUTHOR_PATTERN.test(effectiveRaw)) ?
            effectiveRaw :
            (repoLabel || USER_DEVELOPER_NAME);
    } else if (kind === 'device') {
        if (String(data.deviceId || '') === 'null') {
            displayAuthor = '';
        } else {
            displayAuthor = rawAuthor || rawManufactor || 'OpenBlock';
        }
    } else if (kind === 'tutorial') {
        displayAuthor = rawAuthor || 'Scratch';
    } else if (rawAuthor) {
        displayAuthor = rawAuthor;
    } else if (SCRATCH_BUILTIN_EXT_IDS.has(String(data.extensionId || ''))) {
        displayAuthor = 'Scratch';
    } else {
        displayAuthor = 'OpenBlock';
    }

    const noun = KIND_LABELS[kind] || KIND_LABELS.extension;
    let tooltipText = '';
    if (origin === 'official') {
        tooltipText = isVi ?
            `${noun.vi} này được phát triển và bảo trì bởi ${OFFICIAL_DEVELOPER_NAME}.` :
            `This ${noun.en} is developed and maintained by ${OFFICIAL_DEVELOPER_NAME}.`;
    } else if (origin === 'user') {
        tooltipText = isVi ?
            `${noun.vi} này do người dùng (${displayAuthor}) tự tạo hoặc nhập cục bộ.` :
            `This ${noun.en} was created or imported locally by ${displayAuthor}.`;
    } else if (origin === 'third-party') {
        const suffix = repoLabel ? ` (${repoLabel})` : '';
        tooltipText = isVi ?
            `${noun.vi} này do bên thứ ba / cộng đồng${suffix} phát triển.` :
            `This ${noun.en} is developed by a third party${suffix}.`;
    } else {
        tooltipText = isVi ?
            `${noun.vi} nguyên bản từ ${displayAuthor} (OpenBlock / Scratch).` :
            `Built-in ${noun.en} from ${displayAuthor} (OpenBlock / Scratch).`;
    }

    return {
        origin,
        displayAuthor,
        tooltipText,
        repoLabel
    };
};

export {
    OFFICIAL_DEVELOPER_NAME,
    USER_DEVELOPER_NAME,
    extractRepoShortLabel,
    isOfficialRegistryUrl,
    resolveDeveloperAttribution
};
