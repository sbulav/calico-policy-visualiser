declare module '*/generated/profile/header.js' {
  const header: { mountHeader(element: HTMLElement): () => void } | null;
  export default header;
}

declare module '*/generated/profile/preferences.js' {
  const preferences: {
    readTheme(): string | null;
    writeTheme(id: string): void;
  } | null;
  export default preferences;
}
