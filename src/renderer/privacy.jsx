/* eslint-disable max-len */
import React from 'react';

import styles from './privacy.css';

const PrivacyElement = () => (
    <div className={styles.privacyBox}>
        <h1>MKEBlock Privacy Policy</h1>
        <i>Effective: MakerEDU.vn</i>
        <p>
            MKEBlock (developed by <a
                href="https://makeredu.vn"
                target="_blank"
                rel="noopener noreferrer"
            >MakerEDU.vn</a>) is a desktop offline programming environment for students, teachers, and hardware kits.
        </p>
        <h2>Data Storage &amp; Telemetry</h2>
        <ul>
            <li>
                <b>Local Projects:</b> All project files (<code>.ob</code>), custom extensions, and custom board
                configurations are stored locally on your computer.
            </li>
            <li>
                <b>No Background Telemetry:</b> MKEBlock disables automatic usage telemetry transmission to external
                third-party servers.
            </li>
            <li>
                <b>Optional Online Features:</b> When you open the Online Extension Manager or check for application
                updates, MKEBlock connects directly to official release and extension repositories hosted by MakerEDU or
                URLs you explicitly enter.
            </li>
        </ul>
        <h2>Contact Us</h2>
        <p>
            For technical support or privacy inquiries, please contact <a
                href="https://makeredu.vn"
                target="_blank"
                rel="noopener noreferrer"
            >MakerEDU.vn</a>.
        </p>
    </div>
);

export default <PrivacyElement />;
