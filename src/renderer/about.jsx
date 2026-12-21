import React from 'react';
import {productName, version} from '../../package.json';

import logo from '../icon/MKEBlockDesktop.svg';
import createLiteAddonSlot from './liteAddonSlot';
import styles from './about.css';

const AboutElement = () => (
    <div className={styles.aboutBox}>
        <div><img
            alt={`${productName} icon`}
            src={logo}
            className={styles.aboutLogo}
        /></div>
        <div className={styles.aboutText}>
            <h2>{productName}</h2>
            <div className={styles.aboutSubtitle}>
                <a
                    href="https://makeredu.vn"
                    target="_blank"
                    rel="noopener noreferrer"
                >MakerEDU.vn</a>
            </div>
            <div className={styles.aboutVersion}>Version {version}</div>
            <table className={styles.aboutDetails}><tbody>
                {
                    ['Electron', 'Chrome', 'Node'].map(component => {
                        const componentVersion = process.versions[component.toLowerCase()];
                        return <tr key={component}><td>{component}</td><td>{componentVersion}</td></tr>;
                    })
                }
            </tbody></table>
            <div className={styles.aboutFooter}>Based on OpenBlock &amp; Scratch</div>
        </div>
    </div>
);

const AboutWindowSlot = createLiteAddonSlot('AboutWindow', AboutElement);

export default <AboutWindowSlot />;
