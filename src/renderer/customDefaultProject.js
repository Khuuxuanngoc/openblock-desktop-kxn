import {defineMessages} from 'react-intl';
import sharedMessages from 'openblock-gui/src/lib/shared-messages';

import popWav from '!arraybuffer-loader!openblock-gui/src/lib/default-project/83a9787d4cb6f3b7632b4ddfebf74367.wav';
import meowWav from '!arraybuffer-loader!openblock-gui/src/lib/default-project/4e080acae1c3dc65eef30f07c2b0d4a5.wav';
import backdrop from '!raw-loader!openblock-gui/src/lib/default-project/cd21514d0531fdffb22204e0ec5ed84a.svg';
import orcaIdleSvg from '!raw-loader!./default-mascot/orca-idle.svg';
import orcaSwimSvg from '!raw-loader!./default-mascot/orca-swim.svg';
import orcaSignalSvg from '!raw-loader!./default-mascot/orca-signal.svg';
import orcaHappySvg from '!raw-loader!./default-mascot/orca-happy.svg';
import orcaAlertSvg from '!raw-loader!./default-mascot/orca-alert.svg';

const ORCA_ASSETS = [
    {
        id: '1e525c9c82d6e18a0f0c1481a8fee717',
        name: 'Orca Idle',
        centerX: 95,
        centerY: 72,
        svg: orcaIdleSvg
    },
    {
        id: '579b3338d4835874a9e55fb314ef3c98',
        name: 'Orca Swim',
        centerX: 95,
        centerY: 72,
        svg: orcaSwimSvg
    },
    {
        id: '58798915aa48d77e11641b74b5a07591',
        name: 'Orca Signal',
        centerX: 95,
        centerY: 72,
        svg: orcaSignalSvg
    },
    {
        id: '4a2941642d4b5c985e216c500c5d2bc4',
        name: 'Orca Happy',
        centerX: 95,
        centerY: 72,
        svg: orcaHappySvg
    },
    {
        id: 'af2200d3d0afedba0371282bc35b7daa',
        name: 'Orca Alert',
        centerX: 95,
        centerY: 72,
        svg: orcaAlertSvg
    }
];

const messages = Object.assign({}, defineMessages({
    chirp: {
        defaultMessage: 'Chirp',
        description: 'Name for the chirp sound',
        id: 'gui.defaultProject.chirp'
    }
}), sharedMessages);

const defaultTranslator = msgObj => msgObj.defaultMessage;

const buildOrcaCostumes = () => ORCA_ASSETS.map(item => ({
    assetId: item.id,
    name: item.name,
    bitmapResolution: 1,
    md5ext: `${item.id}.svg`,
    dataFormat: 'svg',
    rotationCenterX: item.centerX,
    rotationCenterY: item.centerY
}));

const buildProjectData = translateFunction => {
    const translator = translateFunction || defaultTranslator;
    return {
        targets: [
            {
                isStage: true,
                name: 'Stage',
                variables: {},
                lists: {},
                broadcasts: {},
                blocks: {},
                currentCostume: 0,
                costumes: [
                    {
                        assetId: 'cd21514d0531fdffb22204e0ec5ed84a',
                        name: translator(messages.backdrop, {index: 1}),
                        md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg',
                        dataFormat: 'svg',
                        rotationCenterX: 240,
                        rotationCenterY: 180
                    }
                ],
                sounds: [
                    {
                        assetId: '83a9787d4cb6f3b7632b4ddfebf74367',
                        name: translator(messages.pop),
                        dataFormat: 'wav',
                        format: '',
                        rate: 11025,
                        sampleCount: 258,
                        md5ext: '83a9787d4cb6f3b7632b4ddfebf74367.wav'
                    }
                ],
                volume: 100
            },
            {
                isStage: false,
                name: 'MKE Orca',
                variables: {},
                lists: {},
                broadcasts: {},
                blocks: {},
                currentCostume: 0,
                costumes: buildOrcaCostumes(),
                sounds: [
                    {
                        assetId: '4e080acae1c3dc65eef30f07c2b0d4a5',
                        name: translator(messages.chirp),
                        dataFormat: 'wav',
                        format: '',
                        rate: 22050,
                        sampleCount: 18688,
                        md5ext: '4e080acae1c3dc65eef30f07c2b0d4a5.wav'
                    }
                ],
                volume: 100,
                visible: true,
                x: 0,
                y: 0,
                size: 100,
                direction: 90,
                draggable: false,
                rotationStyle: 'all around'
            }
        ],
        meta: {
            semver: '3.0.0',
            vm: '0.1.0',
            agent: 'MKEBlock'
        }
    };
};

/**
 * Build the default project JSON and pre-cached Vector SVG asset list featuring the MKE Orca mascot.
 * @param {Function} translator - react-intl message formatting function.
 * @returns {Array.<object>} list of default project and media assets for ScratchStorage.
 */
const defaultProject = translator => {
    let TextEncoderImpl;
    if (typeof TextEncoder === 'undefined') {
        TextEncoderImpl = require('text-encoding').TextEncoder;
    } else {
        TextEncoderImpl = TextEncoder;
    }
    const encoder = new TextEncoderImpl();
    const projectJson = buildProjectData(translator);

    return [
        {
            id: 0,
            assetType: 'Project',
            dataFormat: 'JSON',
            data: JSON.stringify(projectJson)
        },
        {
            id: '83a9787d4cb6f3b7632b4ddfebf74367',
            assetType: 'Sound',
            dataFormat: 'WAV',
            data: new Uint8Array(popWav)
        },
        {
            id: '4e080acae1c3dc65eef30f07c2b0d4a5',
            assetType: 'Sound',
            dataFormat: 'WAV',
            data: new Uint8Array(meowWav)
        },
        {
            id: 'cd21514d0531fdffb22204e0ec5ed84a',
            assetType: 'ImageVector',
            dataFormat: 'SVG',
            data: encoder.encode(backdrop)
        },
        ...ORCA_ASSETS.map(item => ({
            id: item.id,
            assetType: 'ImageVector',
            dataFormat: 'SVG',
            data: encoder.encode(item.svg)
        }))
    ];
};

export {
    ORCA_ASSETS,
    defaultProject as default
};
