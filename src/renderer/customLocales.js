import originalLocales, {localeData, localeMap, isRtl} from 'openblock-l10n';

const enhancedLocales = Object.assign(
    {
        en: originalLocales.en || {name: 'English'},
        vi: {name: 'Tiếng Việt'}
    },
    originalLocales
);

export {
    enhancedLocales as default,
    localeData,
    localeMap,
    isRtl
};
