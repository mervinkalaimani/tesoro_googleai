// Clerk's browser SDK touches `window` when imported, so the Worker gets this
// empty stand-in; getClerk() only ever runs in the browser.
export class Clerk {}
