const {spawnSync} = require('child_process');
const fs = require('fs');
const path = require('path');

const {buildAddonBundle} = require('./build-addon-bundle');

const parseCliArgs = argv => {
    const out = {};
    argv.slice(2).forEach(arg => {
        const match = /^--([^=]+)(?:=(.*))?$/.exec(arg);
        if (match) {
            out[match[1]] = typeof match[2] === 'string' ? match[2] : 'true';
        }
    });
    return out;
};

const parseSemverParts = version => {
    const clean = String(version || '').trim()
        .replace(/^v/i, '');
    const match = /^(\d+)\.(\d+)\.(\d+)/.exec(clean);
    if (!match) {
        return null;
    }
    return [Number(match[1]), Number(match[2]), Number(match[3])];
};

const compareSemver = (a, b) => {
    const pa = parseSemverParts(a);
    const pb = parseSemverParts(b);
    if (!pa && !pb) {
        return 0;
    }
    if (!pa) {
        return -1;
    }
    if (!pb) {
        return 1;
    }
    for (let i = 0; i < 3; i++) {
        if (pa[i] !== pb[i]) {
            return pa[i] - pb[i];
        }
    }
    return 0;
};

/**
 * Increment patch component of a semver-like string (`1.0.1` -> `1.0.2`, `1.2.9` -> `1.2.10`).
 * @param {string} currentVersion - current manifest version string.
 * @returns {string} next bumped version string.
 */
const bumpPatchVersion = currentVersion => {
    const parts = parseSemverParts(currentVersion);
    if (!parts) {
        return '1.0.1';
    }
    return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
};

const runGit = (repoDir, args) => {
    const res = spawnSync('git', args, {
        cwd: repoDir,
        shell: false,
        encoding: 'utf8'
    });
    if (res.error) {
        throw res.error;
    }
    if (res.status !== 0) {
        const errText = (res.stderr || res.stdout || `git ${args[0]} failed (exit ${res.status})`).trim();
        throw new Error(`[${path.basename(repoDir)}] git ${args.join(' ')} failed: ${errText}`);
    }
    return String(res.stdout || '').trim();
};

const readCurrentVersion = (manifestPath, pubRepoDir = null) => {
    const candidates = [];
    if (fs.existsSync(manifestPath)) {
        try {
            const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
            if (raw && raw.version) {
                candidates.push(String(raw.version));
            }
        } catch (err) {
            // Ignore malformed local manifest.
        }
    }

    if (pubRepoDir && fs.existsSync(path.join(pubRepoDir, '.git'))) {
        try {
            const headManifest = runGit(pubRepoDir, ['show', 'HEAD:addon-manifest.json']);
            const parsedHead = JSON.parse(headManifest);
            if (parsedHead && parsedHead.version) {
                candidates.push(String(parsedHead.version));
            }
        } catch (err) {
            // Ignore if HEAD has no addon-manifest.json yet.
        }

        try {
            const logSubjects = runGit(pubRepoDir, ['log', '-n', '30', '--pretty=format:%s']);
            logSubjects.split(/\r?\n/).forEach(line => {
                const match = /\bv?(\d+\.\d+\.\d+)\b/.exec(line);
                if (match && match[1]) {
                    candidates.push(match[1]);
                }
            });
        } catch (err) {
            // Ignore git log failures.
        }
    }

    if (candidates.length === 0) {
        return '1.0.0';
    }
    candidates.sort(compareSemver);
    return candidates[candidates.length - 1];
};

const getCurrentBranch = repoDir => {
    const branch = runGit(repoDir, ['rev-parse', '--abbrev-ref', 'HEAD']);
    return branch && branch !== 'HEAD' ? branch : 'main';
};

const commitAndPushRepo = (repoDir, commitMessage, {dryRun, noPush}) => {
    if (!fs.existsSync(path.join(repoDir, '.git'))) {
        return {skipped: true, reason: 'Not a git repository'};
    }
    const status = runGit(repoDir, ['status', '--porcelain']);
    if (!status) {
        return {skipped: true, reason: 'No changes to commit'};
    }
    const branch = getCurrentBranch(repoDir);
    if (dryRun) {
        return {dryRun: true, branch, changedLines: status.split(/\r?\n/).length};
    }

    runGit(repoDir, ['add', '-A']);
    runGit(repoDir, ['commit', '-m', commitMessage]);
    if (!noPush) {
        runGit(repoDir, ['push', 'origin', branch]);
    }
    return {committed: true, pushed: !noPush, branch};
};

/**
 * One-command pipeline: read current OTA version -> auto-bump patch -> build minified bundle ->
 * commit & push Private source (`myBlockAddon-src`) + Public OTA bundle (`myBlockAddon`).
 * @param {object} [options] - `{rootDir, version, notes, minify, dryRun, noPush}`.
 * @returns {Promise<object>} summary of build & git actions.
 */
const publishAddon = async (options = {}) => {
    const rootDir = path.resolve(options.rootDir || path.join(__dirname, '..'));
    const srcRepoDir = path.join(rootDir, 'Make_myBlock', 'myBlockAddon-src');
    const pubRepoDir = path.join(rootDir, 'Make_myBlock', 'myBlockAddon');
    const entryPath = options.entry || path.join(srcRepoDir, 'src', 'index.js');
    const outDir = options.outDir || pubRepoDir;
    const manifestPath = path.join(outDir, 'addon-manifest.json');

    const prevVersion = readCurrentVersion(manifestPath, pubRepoDir);
    const nextVersion = options.version ? String(options.version).trim() : bumpPatchVersion(prevVersion);
    const notes = options.notes ? String(options.notes).trim() : `OTA update v${nextVersion}`;
    const dryRun = options.dryRun === true || String(options.dryRun).toLowerCase() === 'true';
    const noPush = options.noPush === true || String(options.noPush).toLowerCase() === 'true';
    const minify = options.minify === null || typeof options.minify === 'undefined' ?
        true :
        !(options.minify === false || String(options.minify).toLowerCase() === 'false');

    if (!fs.existsSync(entryPath)) {
        throw new Error(`Addon entry source not found: ${entryPath}`);
    }

    let built = null;
    if (!dryRun) {
        built = await buildAddonBundle({
            entry: entryPath,
            outDir,
            version: nextVersion,
            minify,
            notes
        });
    }

    const srcGit = commitAndPushRepo(
        srcRepoDir,
        `chore: update addon source for v${nextVersion}`,
        {dryRun, noPush}
    );
    const pubGit = commitAndPushRepo(
        pubRepoDir,
        `release: OTA addon v${nextVersion}`,
        {dryRun, noPush}
    );

    return {
        ok: true,
        prevVersion,
        version: nextVersion,
        minify,
        dryRun,
        sha256: built ? built.sha256 : '',
        manifestPath,
        srcGit,
        pubGit
    };
};

if (require.main === module) {
    const cli = parseCliArgs(process.argv);
    const opts = {
        version: cli.version,
        notes: cli.notes,
        minify: cli.minify,
        dryRun: cli['dry-run'] || cli.dryRun,
        noPush: cli['no-push'] || cli.noPush
    };

    publishAddon(opts)
        .then(res => {
            console.log('=== MKEBlock OTA Addon Publish ==='); // eslint-disable-line no-console
            console.log(`Version : ${res.prevVersion} -> ${res.version}`); // eslint-disable-line no-console
            console.log(`Minify  : ${res.minify}`); // eslint-disable-line no-console
            if (res.sha256) {
                console.log(`SHA-256 : ${res.sha256}`); // eslint-disable-line no-console
            }
            console.log(`Source (myBlockAddon-src): ${JSON.stringify(res.srcGit)}`); // eslint-disable-line no-console
            console.log(`Public (myBlockAddon)    : ${JSON.stringify(res.pubGit)}`); // eslint-disable-line no-console
        })
        .catch(err => {
            console.error(`Publish failed: ${err.message || err}`); // eslint-disable-line no-console
            process.exit(1);
        });
}

module.exports = {
    bumpPatchVersion,
    publishAddon,
    readCurrentVersion
};
