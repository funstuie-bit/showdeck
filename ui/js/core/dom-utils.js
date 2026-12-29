// Shared lightweight DOM element and browser Blob download helpers.
// Independent of main.js so tools and stores can share them without coupling
// to the router.

export function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

export function downloadBlob(blob, filename, revokeMs = 1000) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), revokeMs);
}

export function downloadText(text, filename, type = 'text/plain; charset=utf-8', revokeMs = 1000) {
  downloadBlob(new Blob([text], { type }), filename, revokeMs);
}

export function downloadJson(data, filename) {
  downloadText(JSON.stringify(data, null, 2), filename, 'application/json');
}
