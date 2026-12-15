const fs = require('fs');

const HEADERS_EXPR =
    "{Authorization: 'Bearer ' + process.env.GITHUB_TOKEN, 'User-Agent': 'mkeblock-ci'}";
const FETCH_OPTS_EXPR =
    `process.env.GITHUB_TOKEN ? {headers: ${HEADERS_EXPR}} : {}`;
const SUPERAGENT_HEADERS_EXPR =
    `process.env.GITHUB_TOKEN ? ${HEADERS_EXPR} : {}`;

/**
 * Patch a fetch helper inside node_modules so GitHub API calls attach GITHUB_TOKEN when available.
 * @param {string} filePath - Relative path to the file inside node_modules.
 * @param {string} target - Exact source snippet to replace.
 * @param {string} replacement - Replacement snippet.
 */
const patchFile = (filePath, target, replacement) => {
    const content = fs.readFileSync(filePath, 'utf8');
    if (content.includes(replacement)) {
        return;
    }
    if (!content.includes(target)) {
        throw new Error(`Expected snippet not found in ${filePath}`);
    }
    fs.writeFileSync(filePath, content.replace(target, replacement));
};

patchFile(
    'node_modules/openblock-resource/script/download.js',
    'fetch(url)\n            .then(res => resolve(res.json()))',
    `fetch(url, ${FETCH_OPTS_EXPR})\n            .then(res => resolve(res.json()))`
);

patchFile(
    'node_modules/openblock-link/script/download-tools.js',
    'axios.get(releaseApiUrl)',
    `axios.get(releaseApiUrl, ${FETCH_OPTS_EXPR})`
);

patchFile(
    'node_modules/download-github-release/lib/getReleases.js',
    '_superagent2.default.get(url)',
    `_superagent2.default.get(url).set(${SUPERAGENT_HEADERS_EXPR})`
);

console.log('Patched fetch scripts to use GITHUB_TOKEN for api.github.com');
