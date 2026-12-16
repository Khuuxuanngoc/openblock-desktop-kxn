/**
 * Starter MKEBlock Addon bundle for `Khuuxuanngoc/myBlockAddon`.
 * Edit and compile this file using `npm run build:addon`, then push `dist-addon/`
 * (`addon-manifest.json` + `mkeblock-addons-renderer.js`) to your GitHub repo.
 *
 * @param {object} host - `window.MKEBlockAddonHost` provided by MKEBlock Desktop.
 */
export const register = host => {
    if (!host || !host.libs || !host.libs.React) {
        return;
    }

    const {React} = host.libs;

    /**
     * Example lightweight badge rendered cleanly inside `WorkspaceOverlay` slot.
     * @returns {React.Element} badge node.
     */
    const SampleAddonBadge = () => React.createElement(
        'div',
        {
            style: {
                position: 'fixed',
                right: '14px',
                bottom: '10px',
                zIndex: 4800,
                background: 'rgba(15, 23, 42, 0.85)',
                color: '#e2e8f0',
                padding: '4px 10px',
                borderRadius: '999px',
                fontSize: '11px',
                fontWeight: 600,
                pointerEvents: 'none'
            }
        },
        'MKE Addon Live v1.0.1'
    );

    host.registerSlot('WorkspaceOverlay', SampleAddonBadge);
};

export default register;
