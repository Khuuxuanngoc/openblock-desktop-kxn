const SVG_XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="no"?>';

/**
 * Escape special HTML characters to prevent injection inside generated documentation widgets.
 * @param {string} raw - arbitrary text.
 * @returns {string} HTML-escaped string.
 */
const escapeHtml = raw => String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Derive a clean export filename with requested extension.
 * @param {string} rawTitle - project or suggested base title.
 * @param {string} extension - file extension without leading dot (e.g. 'svg', 'png', 'html').
 * @returns {string} sanitized filename.
 */
const sanitizeExportFilename = (rawTitle, extension = 'svg') => {
    const ext = String(extension || 'svg')
        .replace(/^\.+/, '')
        .toLowerCase();
    const withoutPrevExt = String(rawTitle || 'mkeblock-blocks').replace(/\.(png|svg|html?|mkeb|ob)$/i, '');
    const safe = withoutPrevExt
        .trim()
        .replace(/[<>:"/\\|?]+/g, '-')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '') || 'mkeblock-blocks';
    return `${safe}.${ext}`;
};

/**
 * Ensure an exported SVG string starts with a standard UTF-8 XML declaration for PDF/Word/Illustrator editors.
 * @param {string} svgSrc - SVG markup string.
 * @returns {string} standalone XML SVG string.
 */
const buildStandaloneSvgDocument = svgSrc => {
    const trimmed = String(svgSrc || '').trim();
    if (!trimmed) {
        return '';
    }
    const normalizedStyles = trimmed.replace(
        /<style([^>]*)>\s*(?:&lt;|<)!\[CDATA\[([\s\S]*?)\]\](?:&gt;|>)\s*<\/style>/gi,
        (match, attrs, css) => `<style${attrs}><![CDATA[\n${css.replace(/\]\]>/g, '')}\n]]></style>`
    );
    if (normalizedStyles.startsWith('<?xml')) {
        return normalizedStyles;
    }
    return `${SVG_XML_HEADER}\n${normalizedStyles}`;
};

/**
 * Strip leading XML/DOCTYPE header and XML CDATA markers inside `<style>` so SVG markup embeds
 * cleanly inside HTML5 documents without parser or CSS issues.
 * @param {string} svgSrc - raw or XML-prefixed SVG markup.
 * @returns {string} bare `<svg ...>...</svg>` element string.
 */
const stripSvgXmlPreamble = svgSrc => String(svgSrc || '')
    .replace(/^\uFEFF/, '')
    .replace(/<\?xml[\s\S]*?\?>\s*/i, '')
    .replace(/<!DOCTYPE[\s\S]*?>\s*/i, '')
    .replace(
        /<style([^>]*)>\s*(?:&lt;|<)!\[CDATA\[([\s\S]*?)\]\](?:&gt;|>)\s*<\/style>/gi,
        (match, attrs, css) => `<style${attrs}>${css}</style>`
    )
    .trim();

/**
 * Build a scoped interactive HTML widget fragment (no `<html>` wrapper) suitable for pasting directly into
 * web documentation pages, blogs, LMS lessons, Markdown, or standalone `.html` wrappers.
 * @param {object} options - `{title, svgMarkup, generatedCode, codeLanguage, deviceName, widgetId}`.
 * @returns {string} self-contained `<div class="mkeblock-embed">...</div>` + `<style>` + `<script>`.
 */
const buildInteractiveEmbedFragment = options => {
    const opts = options || {};
    const title = String(opts.title || 'MKEBlock Program').trim();
    const deviceName = String(opts.deviceName || '').trim();
    const codeText = String(opts.generatedCode || '').trim();
    const codeLanguage = String(opts.codeLanguage || 'C++').trim();
    const hasMeaningfulCode = Boolean(codeText && codeText !== '// Monaco editor');
    const inlineSvg = stripSvgXmlPreamble(opts.svgMarkup || '');
    const randomSuffix = Math.random()
        .toString(36)
        .slice(2, 9);
    const widgetId = String(opts.widgetId || `mkeblock_widget_${randomSuffix}`);
    const escId = escapeHtml(widgetId);

    const codeTabButton = hasMeaningfulCode ?
        `<button type="button" class="mke-tab" data-tab="code">${escapeHtml(codeLanguage)} Code</button>` :
        '';
    const copyCodeButton = hasMeaningfulCode ?
        '<button type="button" class="mke-btn" data-action="copy-code">Copy Code</button>' :
        '';
    const codePanelHtml = hasMeaningfulCode ?
        `<pre><code>${escapeHtml(codeText)}</code></pre>` :
        '';
    const codePanel = hasMeaningfulCode ?
        `<div class="mke-panel" data-panel="code" style="display:none;">${codePanelHtml}</div>` :
        '';
    const badgeHtml = deviceName ? `<span class="mke-badge">${escapeHtml(deviceName)}</span>` : '';

    return [
        `<div id="${escId}" class="mke-embed-card">`,
        '  <style>',
        `    #${escId}.mke-embed-card{border:1px solid #d5e0ef;border-radius:10px;overflow:hidden;` +
        'background:#fff;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a;' +
        'margin:12px 0;box-shadow:0 4px 14px rgba(15,23,42,.06);}',
        `    #${escId} .mke-bar{display:flex;flex-wrap:wrap;align-items:center;` +
        'justify-content:space-between;gap:8px;padding:9px 13px;background:#f4f8ff;' +
        'border-bottom:1px solid #dbe6f5;}',
        `    #${escId} .mke-title{font-weight:700;font-size:14px;` +
        'display:flex;align-items:center;gap:8px;}',
        `    #${escId} .mke-badge{font-size:11px;font-weight:600;padding:2px 8px;` +
        'border-radius:999px;background:#e0ecff;color:#1d4ed8;}',
        `    #${escId} .mke-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px;}`,
        `    #${escId} .mke-tab,#${escId} .mke-btn{border:1px solid #cbd5e1;background:#fff;` +
        'color:#1e293b;border-radius:6px;padding:4px 9px;font-size:12px;font-weight:600;cursor:pointer;}',
        `    #${escId} .mke-tab.is-active{background:#4c97ff;border-color:#4c97ff;color:#fff;}`,
        `    #${escId} .mke-stage{padding:14px;overflow:auto;background:#fbfdff;max-height:560px;}`,
        `    #${escId} .mke-svg-wrap{display:inline-block;transform-origin:0 0;` +
        'transition:transform .12s ease;}',
        `    #${escId} .mke-svg-wrap svg{display:block;max-width:none;}`,
        `    #${escId} pre{margin:0;padding:14px;background:#0f172a;color:#e2e8f0;` +
        'font-size:12.5px;line-height:1.5;overflow:auto;max-height:520px;}',
        '  </style>',
        '  <div class="mke-bar">',
        `    <div class="mke-title"><span>${escapeHtml(title)}</span>${badgeHtml}</div>`,
        '    <div class="mke-actions">',
        '      <button type="button" class="mke-tab is-active" data-tab="blocks">Blocks</button>',
        codeTabButton ? `      ${codeTabButton}` : '',
        '      <button type="button" class="mke-btn" data-action="zoom-out">-</button>',
        '      <button type="button" class="mke-btn" data-action="zoom-reset">100%</button>',
        '      <button type="button" class="mke-btn" data-action="zoom-in">+</button>',
        copyCodeButton ? `      ${copyCodeButton}` : '',
        '    </div>',
        '  </div>',
        '  <div class="mke-panel mke-stage" data-panel="blocks">',
        `    <div class="mke-svg-wrap">${inlineSvg}</div>`,
        '  </div>',
        codePanel ? `  ${codePanel}` : '',
        '  <script>',
        '  (function(){',
        `    var root=document.getElementById(${JSON.stringify(widgetId)});`,
        '    if(!root)return;',
        '    var zoom=1;',
        '    var wrap=root.querySelector(".mke-svg-wrap");',
        '    var resetBtn=root.querySelector("[data-action=zoom-reset]");',
        '    function applyZoom(){',
        '      if(wrap){wrap.style.transform="scale("+zoom.toFixed(2)+")";}',
        '      if(resetBtn){resetBtn.textContent=Math.round(zoom*100)+"%";}',
        '    }',
        '    root.addEventListener("click",function(ev){',
        '      var btn=ev.target.closest("button");if(!btn)return;',
        '      var tab=btn.getAttribute("data-tab");',
        '      if(tab){',
        '        root.querySelectorAll(".mke-tab").forEach(function(t){',
        '          t.classList.toggle("is-active",t.getAttribute("data-tab")===tab);',
        '        });',
        '        root.querySelectorAll(".mke-panel").forEach(function(p){',
        '          p.style.display=p.getAttribute("data-panel")===tab?"block":"none";',
        '        });',
        '        return;',
        '      }',
        '      var act=btn.getAttribute("data-action");',
        '      if(act==="zoom-in"){zoom=Math.min(2.2,zoom+0.15);applyZoom();}',
        '      else if(act==="zoom-out"){zoom=Math.max(0.45,zoom-0.15);applyZoom();}',
        '      else if(act==="zoom-reset"){zoom=1;applyZoom();}',
        '      else if(act==="copy-code"){',
        '        var pre=root.querySelector("pre code");',
        '        if(pre&&navigator.clipboard){',
        '          navigator.clipboard.writeText(pre.textContent||"");',
        '          btn.textContent="Copied!";',
        '          setTimeout(function(){btn.textContent="Copy Code";},1400);',
        '        }',
        '      }',
        '    });',
        '  })();',
        '  </script>',
        '</div>'
    ].filter(Boolean).join('\n');
};

/**
 * Wrap the interactive widget fragment inside a full standalone HTML5 page suitable for saving as `.html`
 * or hosting via `<iframe>` in online tutorials / GitBook / Notion / LMS courses.
 * @param {object} options - same options as `buildInteractiveEmbedFragment`.
 * @returns {string} full `<!DOCTYPE html>` document.
 */
const buildInteractiveEmbedHtmlDocument = options => {
    const opts = options || {};
    const title = String(opts.title || 'MKEBlock Program').trim();
    const fragment = buildInteractiveEmbedFragment(opts);

    return [
        '<!DOCTYPE html>',
        '<html lang="en">',
        '<head>',
        '  <meta charset="UTF-8" />',
        '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
        `  <title>${escapeHtml(title)} - MKEBlock</title>`,
        '  <style>body{margin:0;padding:12px;background:#f8fafc;}</style>',
        '</head>',
        '<body>',
        fragment,
        '</body>',
        '</html>'
    ].join('\n');
};

export {
    SVG_XML_HEADER,
    buildInteractiveEmbedFragment,
    buildInteractiveEmbedHtmlDocument,
    buildStandaloneSvgDocument,
    escapeHtml,
    sanitizeExportFilename,
    stripSvgXmlPreamble
};
