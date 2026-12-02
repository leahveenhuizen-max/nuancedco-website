// Small shared helpers for the Archive of You functions.
export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' },
  });

// Cookie-authenticated writes must come from our own pages.
export const sameOrigin = (req) => {
  const origin = req.headers.get('origin');
  if (!origin) return req.method === 'GET';
  try {
    return new URL(origin).host === new URL(req.url).host;
  } catch {
    return false;
  }
};
