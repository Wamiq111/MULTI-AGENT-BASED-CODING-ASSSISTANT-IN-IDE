/**
 * A browser that navigates away, refreshes or restarts a request mid-flight makes the body read
 * fail ("aborted" / ECONNRESET / truncated JSON). That is not a server fault, so routes answer
 * quietly instead of logging an error and returning a 500.
 */
export function isCancelledRequest(err) {
  const msg = String(err?.message || '');
  return err?.code === 'ECONNRESET' || err?.name === 'AbortError' || /^aborted$/i.test(msg) || /Unexpected end of JSON input/.test(msg);
}

export const cancelledResponse = () =>
  Response.json({ error: 'The request was cancelled before it finished.', code: 'CANCELLED' }, { status: 400 });
