import english from '../public/_locales/en/messages.json';

/** Browser locale in extension pages; readable English in the standalone playground/tests. */
export function t(key: keyof typeof english): string {
  return globalThis.chrome?.i18n?.getMessage(key) || english[key].message;
}
