/** Apple platforms use ⌘ where the rest use Ctrl. For labels only; key handlers accept both. */
export const isApple = (): boolean => /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || "");

/** The modifier key as it is printed on the user's keyboard. */
export const modLabel = (): string => (isApple() ? "⌘" : "Ctrl");
