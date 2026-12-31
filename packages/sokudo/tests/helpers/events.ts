/**
 * Start without listeners at the document, as a page in a browser does. In the tests every built page
 * brings its own copy of the runtime, the server's too, and the first one that listens would handle
 * the events of all.
 */
export function forgetEvents() {
  const page = document as any;
  for (const args of page.__listeners.splice(0)) page.removeEventListener(...args);
  delete page.__sokudoEvents;
}
