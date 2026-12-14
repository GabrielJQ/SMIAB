export const MONTH_NAMES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

/** Colores institucionales Gobierno de México 2024-2030 + neutros de apoyo */
export const BRAND = {
    guinda: '#9F2241',
    guindaDark: '#691C32',
    green: '#235B4E',
    greenDark: '#10312B',
    sand: '#DDC9A3',
    sandDark: '#BC955C',
    gray: '#98989A',
    grayDark: '#6F7271',
} as const;

export const CHART_COLORS = [
    BRAND.guinda,
    BRAND.green,
    BRAND.sandDark,
    BRAND.guindaDark,
    BRAND.greenDark,
    BRAND.grayDark,
    BRAND.sand,
    BRAND.gray,
];

export const CHART_DEFAULTS = {
    animationDuration: 800,
    barRadius: [6, 6, 0, 0] as [number, number, number, number],
    gridStroke: '#e8e6e1',
    tickFill: BRAND.grayDark,
};
