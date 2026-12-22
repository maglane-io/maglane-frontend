/** One entry per list row: what is wrong with it, or null. */
export type EntryProblems = (string | null)[];

export const countProblems = (...lists: EntryProblems[]): number => lists.flat().filter(Boolean).length;

/** The URL's hostname when it is an http or https URL, otherwise null. */
function sourceHost(value: string): string | null {
  try {
    const url = new URL(value.trim());
    return /^https?:$/.test(url.protocol) && url.hostname ? url.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * The hostname the backend blocks for a website entry, or null when it has none. Matches
 * normalizeHostname in the backend: bare hosts get a scheme, case and edge dots are dropped.
 */
function websiteHost(value: string): string | null {
  let trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) {
    return null;
  }
  if (!trimmed.includes('://')) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const host = new URL(trimmed).hostname.toLowerCase().replace(/^\.+|\.+$/g, '');
    return host || null;
  } catch {
    return null;
  }
}

/** Source URLs must be http(s), unique, and not on a blocked website or its subdomains. */
export function findSourceProblems(sources: string[], blockedWebsites: string[]): EntryProblems {
  const blockedHosts = blockedWebsites.map(websiteHost).filter((host): host is string => !!host);
  const seen = new Set<string>();

  return sources.map(raw => {
    const value = raw.trim();
    if (!value) {
      return null;
    }
    const host = sourceHost(value);
    let problem: string | null = null;
    if (!host) {
      problem = 'Not an http or https URL';
    } else if (seen.has(value)) {
      problem = 'Listed twice';
    } else if (blockedHosts.some(blocked => host === blocked || host.endsWith(`.${blocked}`))) {
      problem = `${host} is on the website blacklist`;
    }
    seen.add(value);
    return problem;
  });
}

/** Websites must have a hostname and are compared by it, like the backend does. */
export function findWebsiteProblems(websites: string[]): EntryProblems {
  const seen = new Set<string>();

  return websites.map(raw => {
    if (!raw.trim()) {
      return null;
    }
    const host = websiteHost(raw);
    if (!host) {
      return 'Not a hostname';
    }
    const problem = seen.has(host) ? 'Listed twice' : null;
    seen.add(host);
    return problem;
  });
}
