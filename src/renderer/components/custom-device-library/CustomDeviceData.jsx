import React from 'react';
import {FormattedMessage} from 'react-intl';
import {defaults} from 'lodash';
import {DeviceType} from 'openblock-gui/src/lib/device';
import baseDeviceData, {
    eventBlock,
    makeDeviceLibrary as origMakeDeviceLibrary
} from 'openblock-gui/src/lib/libraries/devices/index.jsx?orig=1';

const analysisRealDeviceId = deviceId => {
    if (typeof deviceId === 'string' && deviceId.indexOf('_') !== -1) {
        return deviceId.split('_')[1];
    }
    return deviceId;
};

const findBaseTemplate = realId => {
    if (realId === 'microPythonEsp32S3') {
        return baseDeviceData.find(d => d.deviceId === 'arduinoEsp32S3') || baseDeviceData[0];
    }
    if (realId === 'microPythonEsp32') {
        return baseDeviceData.find(d => d.deviceId === 'arduinoEsp32') || baseDeviceData[0];
    }
    return baseDeviceData.find(d => d.deviceId === 'arduinoEsp32S3') ||
        baseDeviceData.find(d => d.deviceId === 'arduinoUno') ||
        baseDeviceData[0];
};

const makeSyntheticMicroPythonParent = realId => {
    const iconTemplate = findBaseTemplate(realId) || {};
    return {
        deviceId: realId,
        type: DeviceType.microPython,
        iconURL: iconTemplate.iconURL,
        connectionIconURL: iconTemplate.connectionIconURL,
        connectionSmallIconURL: iconTemplate.connectionSmallIconURL,
        connectingMessage: (
            <FormattedMessage
                defaultMessage="Connecting"
                description="Message to help people connect to their device."
                id="gui.device.connectingMessage"
            />
        ),
        featured: true,
        disabled: false,
        bluetoothRequired: false,
        serialportRequired: true,
        defaultBaudRate: '115200',
        internetConnectionRequired: false,
        launchPeripheralConnectionFlow: true,
        useAutoScan: false,
        programMode: ['upload'],
        programLanguage: ['block', 'microPython'],
        tags: ['microPython'],
        hide: true
    };
};

const SYNTHETIC_PARENTS = [
    makeSyntheticMicroPythonParent('microPython'),
    makeSyntheticMicroPythonParent('microPythonEsp32'),
    makeSyntheticMicroPythonParent('microPythonEsp32S3')
];

const deviceData = baseDeviceData.concat(SYNTHETIC_PARENTS);

const makeDeviceLibrary = (deviceList = null) => {
    if (!deviceList) {
        return origMakeDeviceLibrary();
    }

    const baseResult = origMakeDeviceLibrary(deviceList);
    const seenIds = new Set(baseResult.map(item => item && item.deviceId));
    const extras = [];

    deviceList.forEach(dev => {
        if (!dev || !dev.deviceId || seenIds.has(dev.deviceId)) {
            return;
        }
        const realId = analysisRealDeviceId(dev.deviceId);
        const isMicroPython = dev.type === DeviceType.microPython ||
            (typeof realId === 'string' && realId.startsWith('microPython'));
        if (!isMicroPython && !dev.isCustomBoard) {
            return;
        }
        const matchedSynthetic = SYNTHETIC_PARENTS.find(p => p.deviceId === realId) ||
            makeSyntheticMicroPythonParent(realId);
        extras.push(defaults({}, dev, {hide: false}, matchedSynthetic));
        seenIds.add(dev.deviceId);
    });

    return baseResult.concat(extras);
};

export {
    deviceData as default,
    eventBlock,
    makeDeviceLibrary
};
