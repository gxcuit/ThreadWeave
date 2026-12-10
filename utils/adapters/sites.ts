// DOM-free: shared by WXT at build time and the popup/content script at runtime.
export const sites = {
  chatgpt: {
    hosts: ['chatgpt.com', 'chat.openai.com'],
    conversationPath: /^\/(?:g\/[\w-]+\/)?c\/([\w-]+)\/?$/,
  },
  gemini: {
    hosts: ['gemini.google.com'],
    conversationPath: /^\/(?:u\/\d+\/)?(?:app|gem\/[\w-]+)\/([\w-]+)\/?$/,
  },
};
export type SiteId = keyof typeof sites;
export const siteMatches = Object.values(sites).flatMap(site =>
  site.hosts.map(host => `https://${host}/*` as const)
);

export function siteForUrl(url: URL): SiteId | undefined {
  return url.protocol === 'https:'
    ? (Object.keys(sites) as SiteId[]).find(id => sites[id].hosts.includes(url.hostname))
    : undefined;
}

export function conversationKey(site: SiteId, url: URL, doc: Document): string {
  return doc.documentElement.getAttribute('data-cc-conv-key') ||
    `${site}:${sites[site].conversationPath.exec(url.pathname)?.[1] ?? url.pathname}`;
}
