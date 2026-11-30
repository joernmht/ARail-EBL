// What the EBL tests keep in the browser, shared by the test page and the check page.

/** The student's name. */
export const NAME_KEY = "arail.exam.name";
/** The tickets: their codes. */
export const TICKETS_KEY = "arail.exam.tickets";
/** The test under way: its exam, seed, answers and the question shown. */
export const CURRENT_KEY = "arail.exam.current";
/** A test passed whose ticket could not be signed yet (a page without Web Crypto): signed on the next secure load at this address. */
export const PENDING_KEY = "arail.exam.pending";
