import originalMakeToolboxXML from 'openblock-gui/src/lib/make-toolbox-xml';

import {applyRegisteredToolboxOverrides} from './addonBlocksBridge';
import {injectNonBlockingEventsToolbox} from './nonBlockingTimerBlocks';

/**
 * Wrapped `makeToolboxXML` injecting Addon Block Packs (`device` / `sprite`) and running
 * any registered Toolbox XML modifiers before passing final XML into `openblock-gui`.
 * @param {boolean} isInitialSetup - initial toolbox setup flag.
 * @param {?object} device - active device metadata or null.
 * @param {boolean} isStage - whether Stage is active target.
 * @param {string} targetId - active target ID.
 * @param {Array.<object>} categoriesXML - VM extension category XML list.
 * @param {boolean} isRealtimeMode - true for Sprite mode, false for Device Upload mode.
 * @param {string} costumeName - selected costume name.
 * @param {string} backdropName - selected backdrop name.
 * @param {string} soundName - selected sound name.
 * @returns {string} transformed ScratchBlocks toolbox XML string.
 */
const wrappedMakeToolboxXML = (
    isInitialSetup,
    device = null,
    isStage = true,
    targetId = null,
    categoriesXML = [],
    isRealtimeMode = true,
    costumeName = '',
    backdropName = '',
    soundName = ''
) => {
    const baseXml = originalMakeToolboxXML(
        isInitialSetup,
        device,
        isStage,
        targetId,
        categoriesXML,
        isRealtimeMode,
        costumeName,
        backdropName,
        soundName
    );
    const enrichedXml = injectNonBlockingEventsToolbox(baseXml);
    return applyRegisteredToolboxOverrides(enrichedXml, {
        isInitialSetup,
        device,
        isStage,
        targetId,
        isRealtimeMode
    });
};

export default wrappedMakeToolboxXML;
