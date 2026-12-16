export const register = host => {
    // 1. Go bo slot da override truoc do -> tra lai giao dien goc cho Tutorials
    host.unregisterSlot('TipsLibrary');

    // 2. Vi du an nut Feedback hoac tuy bien CSS giao dien trong lop hoc
    let styleEl = document.getElementById('mke-addon-custom-css');
    if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'mke-addon-custom-css';
        document.head.appendChild(styleEl);
    }
    styleEl.textContent = `
        /* Vi du: doi mau nen thanh MenuBar hoac an mot phan tu cu the */
        [class*="menu-bar_feedback-button"] { display: none !important; }
    `;
};

export default register;