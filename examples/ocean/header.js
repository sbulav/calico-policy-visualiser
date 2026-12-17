export function mountHeader(element) {
  const link = document.createElement('a');
  link.href = 'https://example.org/';
  link.textContent = 'Example portal';
  element.append(link);
  return () => link.remove();
}
