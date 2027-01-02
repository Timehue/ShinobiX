/** Prices shown before confirmation and charged by profile settlement. */
export const PROFILE_RESPEC_COST = 50;
export const PROFILE_TITLE_COST = 10;
export const PROFILE_TITLE_STYLE_COST = 40;
export const PROFILE_TITLE_ICON_COST = 25;
export const PROFILE_TITLE_MAX_LENGTH = 15;

export type ProfileSettlementAction =
    | { type: 'respec-stats' }
    | { type: 'purchase-title'; title: string }
    | { type: 'purchase-title-style'; styleId: string }
    | { type: 'purchase-title-icon'; icon: string };
