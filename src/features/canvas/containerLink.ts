// A container is an embeddable element of the canvas library (D-77), which wants a valid web address.
// This one is never loaded: the content is drawn by us, the strict CSP would refuse it anyway.
const SCHEME = "https://blattwerk.invalid/container/";

export const containerLink = (elementId: string) => `${SCHEME}${elementId}`;
export const isContainerLink = (url: string) => url.startsWith(SCHEME);

/** The element whose blocks a link refers to; differs from the element itself after copying. */
export const linkedElement = (url: string) => url.slice(SCHEME.length);
