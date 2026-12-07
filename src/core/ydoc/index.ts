import { DocumentRegistry } from "./DocumentRegistry";

export { DocumentRegistry, LOAD_ORIGIN } from "./DocumentRegistry";
export { CONTENT_FRAGMENT } from "./pageFormat";

/** The app's single registry: one Yjs document per open page, one write queue per document. */
export const documents = new DocumentRegistry();
