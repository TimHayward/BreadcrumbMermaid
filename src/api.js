// Client for the endpoints in server.mjs. Errors carry the server's own message.
async function request(url, options) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return body;
}

export const listDiagrams = () => request('/api/diagrams');

export const openDiagram = (file) => request(`/api/diagrams/${encodeURIComponent(file)}`);

export const saveDiagram = (file, code, revision) =>
  request(`/api/diagrams/${encodeURIComponent(file)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, revision })
  });

export const moveDiagram = (file, to, revision) =>
  request(`/api/diagrams/${encodeURIComponent(file)}/move`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ to, revision })
  });

export const deleteDiagram = (file) => request(`/api/diagrams/${encodeURIComponent(file)}`, { method: 'DELETE' });
