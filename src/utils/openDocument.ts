// Opens a server-rendered HTML document (invoice, credit note) in a new tab.
//
// Browsers only allow window.open inside the user's click; after an `await`
// the user activation is gone and the popup is blocked silently. So the tab is
// opened first with a placeholder, then the fetched HTML is written into it. If
// the browser still refuses the tab, the document is downloaded instead.
export function openDocumentWindow() {
  const win = window.open('', '_blank');
  if (win) {
    win.opener = null;
    win.document.write('<!doctype html><title>Loading document…</title><p style="font-family:sans-serif;padding:24px">Loading document…</p>');
  }
  return win;
}

export function showDocument(win: Window | null, html: string, filename: string) {
  if (win && !win.closed) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    return;
  }
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function closeDocumentWindow(win: Window | null) {
  if (win && !win.closed) win.close();
}

// Error bodies arrive as a JSON string when the request used responseType:'text'.
export function documentErrorMessage(error: any, fallback: string): string {
  const data = error?.response?.data;
  if (data && typeof data === 'object' && data.error) return data.error;
  if (typeof data === 'string') {
    try {
      const parsed = JSON.parse(data);
      if (parsed?.error) return parsed.error;
    } catch { /* not JSON */ }
  }
  return fallback;
}
