/**
 * The site document, and its package.
 *
 * A `.site` folder holds `site.json` (title, page order, target, brief, what
 * each asset is), `pages/` (one HTML file per page), `styles/site.css` (one
 * stylesheet every page links), `assets/`, and `build/` (what gets published).
 *
 * The decisive difference from a deck: a website IS many files, so the package
 * holds real ones rather than one document split at build time. That costs a
 * little — the app juggles a set of files instead of a string — and buys the
 * thing that matters: what you preview is what you ship, links between pages
 * are real, and an agent can be handed one page without the rest.
 */
import { withSiteFoundation } from './siteFoundation'
import { parseSiteBrand, type SiteBrand } from './siteBrand'
import {
  DEFAULT_HOME_PAGE,
  DEFAULT_SITE_TITLE,
  SITE_STYLESHEET,
} from '../constants'
import type { AssetNote } from './assetNotes'
import { parseCmsCollectionsManifest, type CmsCollection } from './cmsCollections'
import type { Collection } from './siteData'

/** Where a page's look comes from, chosen once at scaffold time. */
export type TargetProfile = 'static-host' | 'vps-git' | 'container'

export interface SitePage {
  /** Path under `pages/`, e.g. `index.html` or `work/index.html`. */
  path: string
  /** The <title>, read from the markup — the page's name in the rail. */
  title: string
  /** What the nav calls it; falls back to the title. */
  label: string
}

/**
 * Where a site went when it was published, kept so the NEXT publish — in this
 * session or a later one — updates the same URL instead of minting a new site.
 *
 * The claim token is the reason this lives in the manifest rather than in
 * memory: the host returns it exactly once and it cannot be recovered, so a
 * token that only ever lived in a ref was lost on the first reload.
 */
export interface PublishedRecord {
  /** Tool id of the service it went to. */
  service: string
  slug: string
  /** Anonymous sites only — returned exactly once, never recoverable. */
  claimToken?: string
  url?: string
  /** ISO timestamp of the last successful publish. */
  at?: string
  /**
   * A fingerprint of every page as it was sent, so the app can say what has
   * moved since without asking the network.
   */
  pages?: Record<string, string>
  /** Fingerprints of the shared stylesheet and the actual published asset bytes. */
  styles?: string
  assets?: Record<string, string>
}

export interface SiteManifest {
  /**
   * The page the site is FOR — a nomination form, a booking, a sign-up.
   *
   * Named by the person, never guessed: it is what the Journeys lens measures
   * every other page against, and a site with no single goal is a real
   * answer, not a missing setting.
   */
  goal?: string

  title: string
  /** Page paths in nav order. A page missing from here is still a page. */
  pages: string[]
  target: TargetProfile
  brief: string
  assets: AssetNote[]
  /** Tool ids the person has said can publish this site. */
  publishTools?: string[]
  /** Roughly how many pages drafting should aim for. */
  pageCount?: number
  /** The look chosen in the wizard (`house` = the organisation's house style). */
  look?: string
  /** The brand the stylesheet's brand block came from, and how it got there. */
  brand?: SiteBrand
  /** Local Markdown/JSON CMS collections authored in PureSite. */
  cmsCollections?: CmsCollection[]
  published?: PublishedRecord
}

export interface SiteDocument {
  title: string
  /** Page path -> markup. The whole site, in memory. */
  pages: Record<string, string>
  styles: string
  manifest: SiteManifest
  /**
   * Records the published site can hold.
   *
   * Kept as the app's own model and written out as the host's manifest at
   * build time, so the package stays readable and the provider-specific
   * shape is generated rather than hand-maintained.
   */
  collections: Collection[]
}

/**
 * True while a site has never been named.
 *
 * The switcher numbers same-named drafts, so an untouched site can be
 * "Untitled site 7" — still unnamed, and still safe to rename from a draft.
 */
export function isDefaultSiteTitle(title: string): boolean {
  return new RegExp(`^${DEFAULT_SITE_TITLE}(\\s+\\d+)?$`, 'i').test(
    (title ?? '').trim(),
  )
}

/**
 * A page's URL path as the site will serve it.
 *
 * `index.html` is the root; `work/index.html` is `/work/`; anything else keeps
 * its name. This is the one place that mapping lives, so the nav, the checker
 * and the build cannot disagree about what a page is called.
 */
export function urlPathFor(page: string): string {
  if (page === DEFAULT_HOME_PAGE) return '/'
  if (page.endsWith(`/${DEFAULT_HOME_PAGE}`)) {
    return `/${page.slice(0, -DEFAULT_HOME_PAGE.length)}`
  }
  return `/${page}`
}

/** Escape HTML special characters for safe interpolation in text or attribute values. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** The <title> of a page, which is also its name in the rail. */
export function titleFromPage(html: string): string {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  return match ? match[1].trim() : ''
}

export function setPageTitle(html: string, title: string): string {
  const safe = escapeHtml(title)
  if (/<title[^>]*>[\s\S]*?<\/title>/i.test(html)) {
    return html.replace(/<title[^>]*>[\s\S]*?<\/title>/i, () => `<title>${safe}</title>`)
  }
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, match => `${match}\n    <title>${safe}</title>`)
  }
  return html
}

/**
 * How far a page sits from the site root, as a relative prefix.
 *
 * `work/index.html` is one level down, so its stylesheet is `../styles/…`.
 * Getting this wrong is invisible on the home page and breaks every nested
 * one, which is exactly the bug a preview that inlines everything would hide
 * — so the paths written to disk are computed here and inlined separately.
 */
export function relativePrefix(page: string): string {
  const depth = page.split('/').length - 1
  return depth === 0 ? '' : '../'.repeat(depth)
}

export function starterPageHtml(title: string, page = DEFAULT_HOME_PAGE): string {
  const up = relativePrefix(page)
  const safe = escapeHtml(title)
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${safe}</title>
    <link rel="stylesheet" href="${up}${SITE_STYLESHEET}" />
  </head>
  <body>
    <main class="page">
      <h1>${safe}</h1>
      <p>Write the page in HTML. Preview it as it will ship. Publish it.</p>
    </main>
  </body>
</html>
`
}

export function starter404Html(siteTitle = DEFAULT_SITE_TITLE): string {
  const safeSite = escapeHtml(siteTitle)
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Page not found · ${safeSite}</title>
    <meta name="description" content="The page you asked for could not be found." />
    <link rel="stylesheet" href="/${SITE_STYLESHEET}" />
  </head>
  <body>
    <main class="page">
      <h1>Page not found</h1>
      <p>That address does not exist on this site. Head back to the <a href="/">home page</a>.</p>
    </main>
  </body>
</html>
`
}

export const STARTER_STYLES = `/* One stylesheet, shared by every page. */
:root {
  --ground: #ffffff;
  --ink: #16181d;
  --ink-soft: #5a6169;
  --accent: #1f6feb;
  --measure: 68ch;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--ground);
  color: var(--ink);
  font: 17px/1.6 system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.page {
  max-width: var(--measure);
  margin: 0 auto;
  padding: var(--space-xl) var(--gutter) var(--space-section);
  display: flex;
  flex-direction: column;
  gap: var(--space-s);
}

h1 {
  margin: 0;
  font-size: var(--step-4);
  line-height: 1.1;
  letter-spacing: var(--tracking-heading);
  text-wrap: balance;
}

p { margin: 0; color: var(--ink-soft); }

a { color: var(--accent); }
`

export function createDefaultSiteDocument(): SiteDocument {
  return {
    title: DEFAULT_SITE_TITLE,
    pages: { [DEFAULT_HOME_PAGE]: starterPageHtml(DEFAULT_SITE_TITLE) },
    styles: withSiteFoundation(STARTER_STYLES),
    manifest: {
      title: DEFAULT_SITE_TITLE,
      pages: [DEFAULT_HOME_PAGE],
      target: 'static-host',
      brief: '',
      assets: [],
    },
    collections: [],
  }
}

/**
 * True while the site is still exactly what a new one starts as.
 *
 * Drafting replaces the starter rather than adding beside it, which is only
 * safe while nobody has touched it — so this asks whether the one page is
 * still the untouched starter, not merely whether there is one page.
 */
export function isUntouchedStarter(document: SiteDocument): boolean {
  const pages = Object.keys(document.pages)
  if (pages.length !== 1 || pages[0] !== DEFAULT_HOME_PAGE) return false
  const html = document.pages[DEFAULT_HOME_PAGE] ?? ''
  return (
    html.includes('Write the page in HTML. Preview it as it will ship.') &&
    isDefaultSiteTitle(titleFromPage(html) || document.title)
  )
}

/** Historical comparison fields are optional; their absence must survive reload. */
function fingerprintMap(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  if (!Object.values(raw).every(value => typeof value === 'string')) return undefined
  return { ...raw as Record<string, string> }
}

/** Keep valid host records even when their comparison evidence is incomplete. */
function parsePublished(raw: unknown): PublishedRecord | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const record = raw as Partial<PublishedRecord>
  if (typeof record.service !== 'string' || !record.service) return undefined
  if (typeof record.slug !== 'string' || !record.slug) return undefined
  const assets = fingerprintMap(record.assets)
  const pages = fingerprintMap(record.pages)
  return {
    service: record.service,
    slug: record.slug,
    ...(typeof record.claimToken === 'string' && record.claimToken
      ? { claimToken: record.claimToken }
      : {}),
    ...(typeof record.url === 'string' && record.url ? { url: record.url } : {}),
    ...(typeof record.at === 'string' && record.at ? { at: record.at } : {}),
    ...(typeof record.styles === 'string' ? { styles: record.styles } : {}),
    ...(assets !== undefined ? { assets } : {}),
    ...(pages !== undefined ? { pages } : {}),
  }
}

export function parseSiteManifest(
  text: string,
  options?: { strict?: boolean },
): SiteManifest {
  const base = createDefaultSiteDocument().manifest
  try {
    const raw: unknown = JSON.parse(text)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      if (options?.strict) {
        throw new Error('site.json must be a JSON object. Keep the file and repair it before reopening the site.')
      }
      return base
    }
    const parsed = raw as Partial<SiteManifest>
    const goal = typeof parsed.goal === 'string' ? parsed.goal : undefined
    const published = parsePublished(parsed.published)
    const brand = parseSiteBrand(parsed.brand)
    const cmsCollections = parseCmsCollectionsManifest(parsed.cmsCollections)
    return {
      title: typeof parsed.title === 'string' ? parsed.title : base.title,
      pages: Array.isArray(parsed.pages)
        ? [...new Set(parsed.pages.filter((page): page is string => typeof page === 'string'))]
        : base.pages,
      target:
        parsed.target === 'vps-git' || parsed.target === 'container'
          ? parsed.target
          : 'static-host',
      brief: typeof parsed.brief === 'string' ? parsed.brief : '',
      assets: Array.isArray(parsed.assets) ? (parsed.assets as AssetNote[]) : [],
      ...(Array.isArray(parsed.publishTools)
        ? {
            publishTools: parsed.publishTools.filter(
              (id): id is string => typeof id === 'string',
            ),
          }
        : {}),
      ...(typeof parsed.pageCount === 'number' &&
      Number.isFinite(parsed.pageCount)
        ? { pageCount: Math.max(1, Math.round(parsed.pageCount)) }
        : {}),
      ...(typeof parsed.look === 'string' && parsed.look
        ? { look: parsed.look }
        : {}),
      ...(goal ? { goal } : {}),
      ...(brand ? { brand } : {}),
      ...(cmsCollections ? { cmsCollections } : {}),
      ...(published ? { published } : {}),
    }
  } catch (error) {
    if (options?.strict) {
      throw new Error(
        `site.json could not be parsed (${error instanceof Error ? error.message : String(error)}). Keep the file and repair it before reopening the site.`,
      )
    }
    return base
  }
}

export function serializeSiteManifest(manifest: SiteManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`
}

/**
 * The pages in the order the nav shows them.
 *
 * The manifest holds the order and the folder holds the truth, so a page
 * added by hand appears at the end rather than vanishing, and a page deleted
 * by hand stops being listed. Neither side has to be corrected by the other.
 */
export function orderedPages(document: SiteDocument): SitePage[] {
  const present = Object.keys(document.pages)
  const presentSet = new Set(present)
  const seen = new Set<string>()
  const ordered: string[] = []
  for (const page of document.manifest.pages) {
    if (presentSet.has(page) && !seen.has(page)) {
      seen.add(page)
      ordered.push(page)
    }
  }
  for (const page of present.filter(p => !seen.has(p)).sort()) {
    seen.add(page)
    ordered.push(page)
  }
  return ordered.map(path => {
    const title = titleFromPage(document.pages[path] ?? '')
    return { path, title: title || path, label: title || path }
  })
}
