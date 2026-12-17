// A tab-local stand-in for a distributor's shared setting.
export function readTheme() {
  return sessionStorage.getItem('example:theme');
}

export function writeTheme(id) {
  sessionStorage.setItem('example:theme', id);
}
