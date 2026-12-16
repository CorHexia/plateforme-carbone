// The app bar's menu button and the bottom bar's "Plus" both open one sheet,
// owned by CompactChrome (the same idiom as the producer search's bus).
export const MORE_SHEET_EVENT = 'plateforme-carbone:open-more-sheet';

export const openMoreSheet = () => window.dispatchEvent(new Event(MORE_SHEET_EVENT));
