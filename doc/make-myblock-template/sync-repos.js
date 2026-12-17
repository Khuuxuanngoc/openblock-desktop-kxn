#!/usr/bin/env node
/* eslint-disable no-console */
const {spawnSync} = require('child_process');
const fs = require('fs');
const path = require('path');

const baseDir = __dirname;
const configPath = path.join(baseDir, 'repos.config.json');
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const pullExisting = !args.includes('--clone-only');

const runGit = (gitArgs, cwd) => {
    if (dryRun) {
        console.log(`[dry-run] (${cwd}) git ${gitArgs.join(' ')}`);
        return {status: 0, stdout: '', stderr: ''};
    }
    return spawnSync('git', gitArgs, {
        cwd,
        stdio: 'inherit',
        encoding: 'utf8'
    });
};

const hasDirtyWorkingTree = repoDir => {
    const res = spawnSync('git', ['status', '--porcelain'], {
        cwd: repoDir,
        encoding: 'utf8'
    });
    return res.status === 0 && Boolean(String(res.stdout || '').trim());
};

const main = () => {
    if (!fs.existsSync(configPath)) {
        console.error(`Missing config file: ${configPath}`);
        process.exit(1);
    }

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const repos = Array.isArray(config.repos) ? config.repos : [];
    let failedCount = 0;

    for (const repo of repos) {
        const name = String((repo && repo.dir) || '').trim();
        const url = String((repo && repo.url) || '').trim();
        const branch = String((repo && repo.branch) || 'main').trim();
        if (!name || !url) {
            continue;
        }

        const targetDir = path.join(baseDir, name);
        console.log(`\n=== [${name}] (${repo.visibility || 'git'}) ===`);

        if (!fs.existsSync(targetDir)) {
            console.log(`Cloning ${url} (${branch}) -> ${name}/`);
            const cloneRes = runGit(['clone', '--branch', branch, url, name], baseDir);
            if (cloneRes.status !== 0) {
                console.error(`Failed to clone ${name}. Check repo exists & Git auth if private.`);
                failedCount += 1;
            }
            continue;
        }

        if (!fs.existsSync(path.join(targetDir, '.git'))) {
            console.warn(`Skipped "${name}": folder exists but is not a git repository.`);
            continue;
        }

        if (!pullExisting) {
            console.log(`Already exists (${name}/), skipped (--clone-only).`);
            continue;
        }

        if (!dryRun && hasDirtyWorkingTree(targetDir)) {
            console.warn(`Skipped pull for "${name}": uncommitted local changes detected.`);
            continue;
        }

        console.log(`Updating ${name}/ (${branch})...`);
        const pullRes = runGit(['pull', '--ff-only', 'origin', branch], targetDir);
        if (pullRes.status !== 0) {
            console.warn(`Could not fast-forward ${name}/ (maybe offline or diverged).`);
            failedCount += 1;
        }
    }

    if (failedCount > 0) {
        console.warn(`\nFinished with ${failedCount} warning(s)/error(s).`);
        process.exitCode = 1;
    } else {
        console.log('\nAll repositories are synced!');
    }
};

main();
