/** Leaves the app for another address. On its own so tests, whose browser can't navigate, replace it. */
export const leaveTo = (url: string) => window.location.assign(url);
