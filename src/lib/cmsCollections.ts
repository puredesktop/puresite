/**
 * Local Markdown / JSON Collections CMS engine for PureSite.
 *
 * Pure, deterministic TypeScript module (zero external dependencies) powering:
 *  - Typed collections (`text`, `markdown`, `number`, `date`, `url`, `boolean`, `tags`)
 *  - Pre-seeded starter templates (`Blog`, `Docs`, `Catalog`) + custom collection builder
 *  - Item CRUD with live Markdown frontmatter + body editing AND JSON import/export
 *  - Strict HTML/Markdown sanitization (no raw `<script>`, `javascript:` URLs, or `on*` handlers)
 *  - Safe page template binding (`cards`, `list`, `detail`) + managed responsive CMS CSS
 *  - Static `rss.xml` and `sitemap.xml` generation with strict XML escaping
 */
import { FOUNDATION_END } from './siteFoundation'
import { escapeHtml, relativePrefix, starterPageHtml, urlPathFor, type SiteDocument } from './siteDocument'

export const CMS_FIELD_TYPES = [
  'text',
  'markdown',
  'number',
  'date',
  'url',
  'boolean',
  'tags',
] as const

export type CmsFieldType = (typeof CMS_FIELD_TYPES)[number]

export type CmsTemplateKind = 'blog' | 'docs' | 'catalog' | 'custom'
export type CmsLayoutMode = 'cards' | 'list' | 'detail'

export type CmsFieldValue = string | number | boolean | string[]

export interface CmsFieldDef {
  id: string
  key: string
  label: string
  type: CmsFieldType
  required?: boolean
  placeholder?: string
}

export interface CmsItem {
  id: string
  slug: string
  title: string
  publishedAt: string
  summary: string
  body: string
  fields: Record<string, CmsFieldValue>
}

export interface CmsCollection {
  id: string
  slug: string
  name: string
  description: string
  templateKind: CmsTemplateKind
  fields: CmsFieldDef[]
  items: CmsItem[]
}

export interface CmsValidationIssue {
  severity: 'error' | 'warning'
  message: string
}

export const CMS_STYLES_START = '/* cms-collections:start */'
export const CMS_STYLES_END = '/* cms-collections:end */'

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

// ── Keys, slugs & URL safety ────────────────────────────────────────────────

export function slugifyCmsKey(raw: string, fallback = 'item'): string {
  const slug = (raw || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
  return slug || fallback
}

export function normalizeFieldKey(raw: string, fallback = 'field'): string {
  const key = (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^[^a-z]+/, '')
    .slice(0, 48)
  if (!key || FORBIDDEN_KEYS.has(key)) return fallback
  return key
}

/**
 * Allow only safe navigation/media URLs: https:, http:, mailto:, hash anchors,
 * or relative site paths. Strictly blocks `javascript:`, `vbscript:`, `data:`,
 * protocol-relative `//`, and control-character obfuscation.
 */
export function sanitizeCmsUrl(raw: string): string {
  const trimmed = (raw || '').trim()
  if (!trimmed) return ''
  // Remove control characters and tabs/newlines that browsers ignore inside scheme names.
  const compact = trimmed.replace(/[\u0000-\u0020\u007f]+/g, '')
  if (!compact) return ''
  if (compact.startsWith('//')) return ''

  // Decode percent-encoded characters for scheme inspection so `%6aavascript:` cannot slip through.
  let decoded = compact
  try {
    decoded = decodeURIComponent(compact)
  } catch {
    decoded = compact
  }
  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(decoded)
  if (schemeMatch) {
    const scheme = schemeMatch[1]!.toLowerCase()
    if (scheme !== 'https' && scheme !== 'http' && scheme !== 'mailto') {
      return ''
    }
    if (scheme === 'https' || scheme === 'http') {
      try {
        const parsed = new URL(trimmed)
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return ''
        return parsed.href
      } catch {
        return ''
      }
    }
    return trimmed.replace(/[\r\n\u0000-\u001f]+/g, '')
  }

  // Relative path or fragment: must not contain raw control chars or backslashes.
  if (/[\u0000-\u001f\u007f\\]/.test(trimmed)) return ''
  if (trimmed.includes('..') && !/^(?:\.\.\/)+[a-zA-Z0-9._/-]+$/.test(trimmed)) return ''
  return trimmed
}

const ALLOWED_HTML_TAGS = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'div', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav',
  'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'hr', 'br',
  'strong', 'em', 'b', 'i', 'small', 'span', 'time', 'a', 'img',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'figure', 'figcaption',
])

const ALLOWED_HTML_ATTRS = new Set([
  'class', 'id', 'href', 'src', 'alt', 'title', 'target', 'rel',
  'loading', 'datetime', 'scope', 'role', 'aria-label',
])

const URL_HTML_ATTRS = new Set(['href', 'src', 'action', 'formaction'])

function sanitizeTagAttributes(rawAttrs: string): string {
  const safeAttrs: string[] = []
  // Quote-aware attribute tokenizer: parses real attributes only, never re-scans inside values.
  const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let m: RegExpExecArray | null
  while ((m = attrRe.exec(rawAttrs)) !== null) {
    const name = m[1]!.toLowerCase()
    if (name.startsWith('on') || name === 'srcdoc' || name === 'style') continue
    const isAllowed = ALLOWED_HTML_ATTRS.has(name) || name.startsWith('data-cms-')
    if (!isAllowed) continue

    const rawVal = m[2] ?? m[3] ?? m[4]
    if (rawVal === undefined) {
      safeAttrs.push(name)
      continue
    }
    // Decode basic HTML entities once before validating URL schemes so `&#106;avascript:` is caught.
    const decodedVal = rawVal
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&#x([0-9a-f]+);?/gi, (_e, hex: string) => {
        const cp = Number.parseInt(hex, 16)
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
      })
      .replace(/&#(\d+);?/g, (_e, dec: string) => {
        const cp = Number.parseInt(dec, 10)
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
      })

    if (URL_HTML_ATTRS.has(name)) {
      const safeUrl = sanitizeCmsUrl(decodedVal)
      if (!safeUrl) continue
      safeAttrs.push(`${name}="${escapeHtml(safeUrl)}"`)
      continue
    }

    safeAttrs.push(`${name}="${escapeHtml(decodedVal)}"`)
  }
  return safeAttrs.length ? ` ${safeAttrs.join(' ')}` : ''
}

/**
 * Defense-in-depth quote-aware allowlist HTML sanitizer for rendered fragments:
 * strips executable tags (`script`, `iframe`, `object`, `embed`, `style`, `svg`, `math`),
 * inline `on*` event handlers, and unsafe URL schemes without ever matching inside
 * quoted attribute values (preventing attribute-quote breakout XSS).
 */
export function sanitizeRenderedHtml(html: string): string {
  let out = html || ''
  // 1. Strip dangerous paired elements and their inner contents
  out = out.replace(/<(script|style|iframe|object|embed|svg|math|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
  // 2. Strip HTML comments
  out = out.replace(/<!--[\s\S]*?-->/g, '')
  // 3. Rebuild every remaining tag through a quote-aware allowlist tokenizer
  out = out.replace(
    /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g,
    (_full, closing: string, rawTag: string, rawAttrs: string, selfClose: string) => {
      const tag = rawTag.toLowerCase()
      if (!ALLOWED_HTML_TAGS.has(tag)) return ''
      if (closing) return `</${tag}>`
      const attrs = sanitizeTagAttributes(rawAttrs)
      const voidTag = tag === 'img' || tag === 'hr' || tag === 'br'
      return voidTag || selfClose ? `<${tag}${attrs} />` : `<${tag}${attrs}>`
    },
  )
  return out
}

// ── Safe Markdown Renderer ──────────────────────────────────────────────────

function renderInlineMarkdown(raw: string): string {
  // 1. Escape ALL raw HTML first so raw `<script>`, `<img onerror=...>`, etc. are inert text.
  const codeSpans: string[] = []
  let text = raw.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const idx = codeSpans.push(`<code>${escapeHtml(code)}</code>`) - 1
    return `\u0000CODE${idx}\u0000`
  })

  // Extract images and links before escaping so URLs can be validated cleanly.
  const tokens: string[] = []
  const stash = (html: string): string => {
    const idx = tokens.push(html) - 1
    return `\u0000TOK${idx}\u0000`
  }

  // Images: ![alt](url) — supports balanced parentheses in URLs
  text = text.replace(
    /!\[([^\]]*)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"]*")?\)/g,
    (_m, altRaw: string, urlRaw: string) => {
      const safeSrc = sanitizeCmsUrl(urlRaw)
      if (!safeSrc) return escapeHtml(altRaw || '')
      const alt = altRaw.trim() || 'Collection figure'
      return stash(
        `<img class="ps-cms-inline-img" src="${escapeHtml(safeSrc)}" alt="${escapeHtml(alt)}" loading="lazy" />`,
      )
    },
  )

  // Links: [label](url) — supports balanced parentheses in URLs
  text = text.replace(
    /\[([^\]]+)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"]*")?\)/g,
    (_m, labelRaw: string, urlRaw: string) => {
      const safeHref = sanitizeCmsUrl(urlRaw)
      const safeLabel = escapeHtml(labelRaw.trim() || safeHref)
      if (!safeHref) return stash(`<span>${safeLabel}</span>`)
      const external = /^https?:\/\//i.test(safeHref)
      const extra = external ? ' target="_blank" rel="noopener noreferrer"' : ''
      return stash(`<a href="${escapeHtml(safeHref)}"${extra}>${safeLabel}</a>`)
    },
  )

  // Escape remaining plain text
  text = escapeHtml(text)

  // Bold and italic
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  text = text.replace(/__([^_]+)__/g, '<strong>$1</strong>')
  text = text.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<em>$1</em>')
  text = text.replace(/(?<!_)_([^_\n]+)_(?!_)/g, '<em>$1</em>')

  // Restore tokens & inline code spans
  text = text.replace(/\u0000TOK(\d+)\u0000/g, (_m, i: string) => tokens[Number(i)] ?? '')
  text = text.replace(/\u0000CODE(\d+)\u0000/g, (_m, i: string) => codeSpans[Number(i)] ?? '')
  return text
}

/**
 * Deterministic, XSS-safe Markdown-to-HTML renderer.
 * Raw HTML is always escaped as text; links & images pass `sanitizeCmsUrl`.
 */
export function renderSafeMarkdown(markdown: string): string {
  const lines = (markdown || '').replace(/\r\n?/g, '\n').split('\n')
  const blocks: string[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]!
    const trimmed = line.trim()

    if (!trimmed) {
      i += 1
      continue
    }

    // Fenced code block (accept any info string like `c++`, `ts title="a"`, etc. so loop always advances)
    const fenceMatch = /^```([^\n]*)$/.exec(trimmed)
    if (fenceMatch) {
      const langRaw = fenceMatch[1]!.trim().split(/\s+/)[0] ?? ''
      const safeLang = langRaw.replace(/[^a-zA-Z0-9_-]/g, '')
      const lang = safeLang ? ` class="language-${escapeHtml(safeLang)}"` : ''
      const codeLines: string[] = []
      i += 1
      while (i < lines.length && !/^```\s*$/.test(lines[i]!.trim())) {
        codeLines.push(lines[i]!)
        i += 1
      }
      if (i < lines.length) i += 1
      blocks.push(`<pre class="ps-cms-code"><code${lang}>${escapeHtml(codeLines.join('\n'))}</code></pre>`)
      continue
    }

    // Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push('<hr />')
      i += 1
      continue
    }

    // Headings (offset to h3..h6 so embedded CMS content never creates duplicate page h1)
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      const rawLevel = headingMatch[1]!.length
      const level = Math.min(6, Math.max(3, rawLevel + 2))
      blocks.push(`<h${level}>${renderInlineMarkdown(headingMatch[2]!.trim())}</h${level}>`)
      i += 1
      continue
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = []
      while (i < lines.length && lines[i]!.trim().startsWith('>')) {
        quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ''))
        i += 1
      }
      blocks.push(`<blockquote><p>${renderInlineMarkdown(quoteLines.join(' '))}</p></blockquote>`)
      continue
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^[-*+]\s+/.test(lines[i]!.trim())) {
        items.push(`<li>${renderInlineMarkdown(lines[i]!.trim().replace(/^[-*+]\s+/, ''))}</li>`)
        i += 1
      }
      blocks.push(`<ul>${items.join('')}</ul>`)
      continue
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i]!.trim())) {
        items.push(`<li>${renderInlineMarkdown(lines[i]!.trim().replace(/^\d+\.\s+/, ''))}</li>`)
        i += 1
      }
      blocks.push(`<ol>${items.join('')}</ol>`)
      continue
    }

    // Paragraph (gather until blank line or next block marker)
    const paraLines: string[] = []
    while (
      i < lines.length &&
      lines[i]!.trim() !== '' &&
      !/^(?:```|#{1,6}\s|>|[-*+]\s|\d+\.\s|(?:-{3,}|\*{3,}|_{3,})$)/.test(lines[i]!.trim())
    ) {
      paraLines.push(lines[i]!.trim())
      i += 1
    }
    if (paraLines.length) {
      blocks.push(`<p>${renderInlineMarkdown(paraLines.join(' '))}</p>`)
    } else {
      // Defensive guarantee: never stall if a line was not claimed by any block matcher.
      blocks.push(`<p>${renderInlineMarkdown(trimmed)}</p>`)
      i += 1
    }
  }

  return sanitizeRenderedHtml(blocks.join('\n'))
}

// ── Field Coercion & Default Values ─────────────────────────────────────────

export function defaultValueForField(type: CmsFieldType): CmsFieldValue {
  switch (type) {
    case 'number':
      return 0
    case 'boolean':
      return false
    case 'tags':
      return []
    case 'date':
      return new Date().toISOString().slice(0, 10)
    case 'url':
    case 'markdown':
    case 'text':
    default:
      return ''
  }
}

export function coerceFieldValue(type: CmsFieldType, raw: unknown): CmsFieldValue {
  switch (type) {
    case 'number': {
      if (typeof raw === 'number' && Number.isFinite(raw)) return raw
      const parsed = Number(String(raw ?? '').trim())
      return Number.isFinite(parsed) ? parsed : 0
    }
    case 'boolean': {
      if (typeof raw === 'boolean') return raw
      const s = String(raw ?? '').trim().toLowerCase()
      return s === 'true' || s === 'yes' || s === '1'
    }
    case 'tags': {
      if (Array.isArray(raw)) {
        return raw.map(v => String(v).trim()).filter(Boolean)
      }
      if (typeof raw === 'string') {
        return raw
          .replace(/^\[|\]$/g, '')
          .split(',')
          .map(s => s.trim().replace(/^["']|["']$/g, ''))
          .filter(Boolean)
      }
      return []
    }
    case 'date': {
      const s = String(raw ?? '').trim()
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
      return s
    }
    case 'url': {
      const s = String(raw ?? '').trim()
      return s ? sanitizeCmsUrl(s) : ''
    }
    case 'markdown':
    case 'text':
    default:
      return raw === undefined || raw === null ? '' : String(raw)
  }
}

// ── Starter Templates (Blog, Docs, Catalog) ─────────────────────────────────

export function createCmsCollectionFromTemplate(kind: Exclude<CmsTemplateKind, 'custom'>): CmsCollection {
  if (kind === 'blog') {
    return {
      id: 'col-blog',
      slug: 'blog',
      name: 'Blog',
      description: 'Editorial essays, release notes, and studio dispatches.',
      templateKind: 'blog',
      fields: [
        { id: 'f-blog-author', key: 'author', label: 'Author', type: 'text', required: true, placeholder: 'Clara Jensen' },
        { id: 'f-blog-category', key: 'category', label: 'Category', type: 'text', placeholder: 'Design Systems' },
        { id: 'f-blog-minutes', key: 'read_minutes', label: 'Read time (min)', type: 'number' },
        { id: 'f-blog-date', key: 'date', label: 'Published date', type: 'date', required: true },
        { id: 'f-blog-source', key: 'canonical_url', label: 'Reference URL', type: 'url', placeholder: 'https://example.org/essay' },
        { id: 'f-blog-featured', key: 'featured', label: 'Featured', type: 'boolean' },
        { id: 'f-blog-tags', key: 'tags', label: 'Tags', type: 'tags', placeholder: 'typography, web' },
        { id: 'f-blog-note', key: 'editor_note', label: 'Editor note', type: 'markdown' },
      ],
      items: [
        {
          id: 'blog-1',
          slug: 'swiss-grids-on-the-modern-web',
          title: 'Swiss Grids on the Modern Web',
          publishedAt: '2026-11-18',
          summary: 'Why hairline rules, fluid clamp() typography, and zero-jump navigation outlast visual trends.',
          body: `## Quiet geometry scales better\n\nModern CSS Grid and fluid \`clamp()\` scales make disciplined Swiss-editorial typography effortless across **390px phones** and **1280px desktops**.\n\n- Keep a consistent container measure (\`64ch–72ch\`)\n- Never shift navigation chrome between sibling pages\n- Verify WCAG 2.2 AA contrast before shipping\n\n> Clarity is not decoration; it is the structure readers navigate by.`,
          fields: {
            author: 'Clara Jensen',
            category: 'Typography',
            read_minutes: 5,
            date: '2026-11-18',
            canonical_url: 'https://puresite.example/blog/swiss-grids-on-the-modern-web',
            featured: true,
            tags: ['typography', 'grid', 'accessibility'],
            editor_note: 'Reviewed against **WCAG 2.2 AA** at 390px and 1280px.',
          },
        },
        {
          id: 'blog-2',
          slug: 'static-publishing-without-lock-in',
          title: 'Static Publishing Without Lock-In',
          publishedAt: '2026-11-09',
          summary: 'How local Markdown collections compile into inspectable HTML, RSS, and sitemaps with zero runtime server.',
          body: `## Own your files\n\nEvery collection item stays plain **Markdown + JSON** inside your site folder. When you publish, PureSite generates:\n\n1. Clean semantic HTML sections\n2. Standards-compliant \`rss.xml\` syndication\n3. Crawlable \`sitemap.xml\` entries\n\nRead the [architecture overview](/docs/getting-started.html) for schema details.`,
          fields: {
            author: 'Henrik Lind',
            category: 'Engineering',
            read_minutes: 4,
            date: '2026-11-09',
            canonical_url: 'https://puresite.example/blog/static-publishing-without-lock-in',
            featured: false,
            tags: ['static-site', 'markdown', 'rss'],
            editor_note: 'Zero external build dependencies required.',
          },
        },
        {
          id: 'blog-3',
          slug: 'mobile-readability-checklist',
          title: 'The 390px Mobile Readability Checklist',
          publishedAt: '2026-10-27',
          summary: 'Eliminate horizontal overflow, undersized 44px tap targets, and low-contrast labels before launch.',
          body: `## Check every screen width\n\nFour defects account for most mobile regressions:\n\n- Fixed pixel widths wider than \`390px\`\n- Contrast ratios falling below \`4.5:1\`\n- Images missing descriptive \`alt\` text\n- Buttons smaller than \`44×44px\`\n\nRun PureSite's live Auto-Fix Audit to catch and patch all four in one click.`,
          fields: {
            author: 'Nadia Okafor',
            category: 'Accessibility',
            read_minutes: 3,
            date: '2026-10-27',
            canonical_url: 'https://puresite.example/blog/mobile-readability-checklist',
            featured: false,
            tags: ['mobile', 'wcag', 'audit'],
            editor_note: 'Pairs directly with the Live Auto-Fix Audit drawer.',
          },
        },
      ],
    }
  }

  if (kind === 'docs') {
    return {
      id: 'col-docs',
      slug: 'docs',
      name: 'Docs',
      description: 'Structured product documentation, guides, and API references.',
      templateKind: 'docs',
      fields: [
        { id: 'f-docs-section', key: 'section', label: 'Section', type: 'text', required: true },
        { id: 'f-docs-order', key: 'order', label: 'Sort order', type: 'number' },
        { id: 'f-docs-version', key: 'version', label: 'Version', type: 'text' },
        { id: 'f-docs-updated', key: 'updated', label: 'Last updated', type: 'date' },
        { id: 'f-docs-spec', key: 'spec_url', label: 'Spec URL', type: 'url' },
        { id: 'f-docs-stable', key: 'stable', label: 'Stable API', type: 'boolean' },
        { id: 'f-docs-tags', key: 'tags', label: 'Topics', type: 'tags' },
        { id: 'f-docs-callout', key: 'callout', label: 'Callout', type: 'markdown' },
      ],
      items: [
        {
          id: 'docs-1',
          slug: 'getting-started',
          title: 'Getting Started with Local Collections',
          publishedAt: '2026-11-20',
          summary: 'Define typed schemas, author entries in Markdown or JSON, and bind them onto any PureSite page.',
          body: `## Quickstart\n\nCreate a collection from a starter template or define your own typed schema.\n\n\`\`\`json\n{\n  "title": "Release 2.4",\n  "date": "2026-11-20",\n  "tags": ["release", "cms"]\n}\n\`\`\`\n\nClick **Bind to Page** to render escaped semantic HTML directly into your layout.`,
          fields: {
            section: 'Fundamentals',
            order: 1,
            version: '1.0',
            updated: '2026-11-20',
            spec_url: 'https://puresite.example/docs/getting-started',
            stable: true,
            tags: ['quickstart', 'schema'],
            callout: 'All Markdown is **sanitized automatically** before rendering.',
          },
        },
        {
          id: 'docs-2',
          slug: 'rss-and-sitemap-feeds',
          title: 'Static RSS & Sitemap Syndication',
          publishedAt: '2026-11-15',
          summary: 'Automatically generate valid XML feeds and search engine sitemaps from your local collections.',
          body: `## Feed generation\n\nPureSite builds \`rss.xml\` and \`sitemap.xml\` deterministically from your site pages and collection entries.\n\n- Every XML field is strictly escaped\n- Invalid control characters are stripped\n- Published dates format cleanly to RFC 822 / ISO 8601`,
          fields: {
            section: 'Publishing',
            order: 2,
            version: '1.0',
            updated: '2026-11-15',
            spec_url: 'https://puresite.example/docs/rss-and-sitemap-feeds',
            stable: true,
            tags: ['rss', 'sitemap', 'seo'],
            callout: 'Export XML directly or ship alongside your static build.',
          },
        },
      ],
    }
  }

  // catalog
  return {
    id: 'col-catalog',
    slug: 'catalog',
    name: 'Catalog',
    description: 'Products, research instruments, editions, or service offerings.',
    templateKind: 'catalog',
    fields: [
      { id: 'f-cat-sku', key: 'sku', label: 'SKU', type: 'text', required: true },
      { id: 'f-cat-price', key: 'price', label: 'Price (USD)', type: 'number', required: true },
      { id: 'f-cat-stock', key: 'in_stock', label: 'In stock', type: 'boolean' },
      { id: 'f-cat-release', key: 'release_date', label: 'Release date', type: 'date' },
      { id: 'f-cat-datasheet', key: 'datasheet_url', label: 'Datasheet URL', type: 'url' },
      { id: 'f-cat-tags', key: 'tags', label: 'Categories', type: 'tags' },
      { id: 'f-cat-specs', key: 'specs', label: 'Specifications', type: 'markdown' },
    ],
    items: [
      {
        id: 'cat-1',
        slug: 'monograph-01-grid-systems',
        title: 'Monograph 01 — Print & Screen Grids',
        publishedAt: '2026-11-12',
        summary: 'Smyth-sewn 240-page reference manual on Swiss editorial grids for print and responsive web.',
        body: `## Edition details\n\nPrinted in Zurich on 120gsm archival uncoated stock with full CSS Grid & typographic scale diagrams.\n\n- 240 pages, Smyth-sewn lay-flat binding\n- Includes downloadable token & grid specimens`,
        fields: {
          sku: 'AN-MONO-01',
          price: 48,
          in_stock: true,
          release_date: '2026-11-12',
          datasheet_url: 'https://puresite.example/catalog/monograph-01',
          tags: ['print', 'edition', 'typography'],
          specs: '**Format:** 170 × 240 mm · **Weight:** 620 g',
        },
      },
      {
        id: 'cat-2',
        slug: 'design-system-audit-workshop',
        title: 'Design System & WCAG Audit Sprint',
        publishedAt: '2026-11-01',
        summary: 'Five-day engineering and typography review covering responsive breakpoints, contrast, and semantic HTML.',
        body: `## Deliverables\n\n1. Complete token & contrast remediation report\n2. Mobile \`390px\` zero-overflow layout pass\n3. Self-hosted WOFF2 typography bundle`,
        fields: {
          sku: 'AN-SRV-WCAG',
          price: 2400,
          in_stock: true,
          release_date: '2026-11-01',
          datasheet_url: 'https://puresite.example/catalog/wcag-sprint',
          tags: ['service', 'accessibility', 'audit'],
          specs: '**Duration:** 5 business days · **Delivery:** Remote or Zurich',
        },
      },
    ],
  }
}

export function createStarterCmsCollections(): CmsCollection[] {
  return [
    createCmsCollectionFromTemplate('blog'),
    createCmsCollectionFromTemplate('docs'),
    createCmsCollectionFromTemplate('catalog'),
  ]
}

export function createCustomCmsCollection(input: {
  name: string
  slug?: string
  description?: string
  fields?: Array<{ key: string; label: string; type: CmsFieldType; required?: boolean }>
}): CmsCollection {
  const name = input.name.trim() || 'Untitled Collection'
  const slug = slugifyCmsKey(input.slug || name, 'collection')
  const fields: CmsFieldDef[] = (input.fields ?? []).map((f, idx) => {
    const key = normalizeFieldKey(f.key || f.label, `field_${idx + 1}`)
    return {
      id: `f-${slug}-${key}-${idx}`,
      key,
      label: f.label.trim() || key,
      type: CMS_FIELD_TYPES.includes(f.type) ? f.type : 'text',
      ...(f.required ? { required: true } : {}),
    }
  })
  return {
    id: `col-${slug}-${Date.now().toString(36)}`,
    slug,
    name,
    description: (input.description ?? '').trim(),
    templateKind: 'custom',
    fields,
    items: [],
  }
}

// ── Collection CRUD & Validation ────────────────────────────────────────────

export function validateCmsCollection(collection: CmsCollection): CmsValidationIssue[] {
  const issues: CmsValidationIssue[] = []
  if (!collection.name.trim()) {
    issues.push({ severity: 'error', message: 'Collection name is required.' })
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(collection.slug)) {
    issues.push({ severity: 'error', message: `Collection slug "${collection.slug}" must use lowercase letters, digits, and hyphens.` })
  }
  const fieldKeys = new Set<string>()
  for (const field of collection.fields) {
    if (!/^[a-z][a-z0-9_]*$/.test(field.key) || FORBIDDEN_KEYS.has(field.key)) {
      issues.push({ severity: 'error', message: `Field key "${field.key}" is invalid.` })
    }
    if (fieldKeys.has(field.key)) {
      issues.push({ severity: 'error', message: `Duplicate field key "${field.key}".` })
    }
    if (!CMS_FIELD_TYPES.includes(field.type)) {
      issues.push({ severity: 'error', message: `Unsupported field type "${String(field.type)}" on "${field.key}".` })
    }
    fieldKeys.add(field.key)
  }
  const slugs = new Set<string>()
  for (const item of collection.items) {
    if (!item.title.trim()) {
      issues.push({ severity: 'warning', message: `Item "${item.slug}" is missing a title.` })
    }
    if (slugs.has(item.slug)) {
      issues.push({ severity: 'error', message: `Duplicate item slug "${item.slug}".` })
    }
    slugs.add(item.slug)
  }
  return issues
}

export function addCmsField(
  collection: CmsCollection,
  input: { label: string; key?: string; type: CmsFieldType; required?: boolean },
): CmsCollection {
  const baseKey = normalizeFieldKey(input.key || input.label, 'field')
  let key = baseKey
  let n = 2
  while (collection.fields.some(f => f.key === key)) {
    key = `${baseKey}_${n++}`
  }
  const field: CmsFieldDef = {
    id: `f-${collection.slug}-${key}-${Date.now().toString(36)}`,
    key,
    label: input.label.trim() || key,
    type: CMS_FIELD_TYPES.includes(input.type) ? input.type : 'text',
    ...(input.required ? { required: true } : {}),
  }
  return {
    ...collection,
    fields: [...collection.fields, field],
    items: collection.items.map(item => ({
      ...item,
      fields: {
        ...item.fields,
        [key]: defaultValueForField(field.type),
      },
    })),
  }
}

export function removeCmsField(collection: CmsCollection, fieldKey: string): CmsCollection {
  return {
    ...collection,
    fields: collection.fields.filter(f => f.key !== fieldKey),
    items: collection.items.map(item => {
      const nextFields = { ...item.fields }
      delete nextFields[fieldKey]
      return { ...item, fields: nextFields }
    }),
  }
}

export function createBlankCmsItem(collection: CmsCollection, title = 'Untitled Entry'): CmsItem {
  const baseSlug = slugifyCmsKey(title, 'entry')
  let slug = baseSlug
  let n = 2
  while (collection.items.some(i => i.slug === slug)) {
    slug = `${baseSlug}-${n++}`
  }
  const fields: Record<string, CmsFieldValue> = {}
  for (const field of collection.fields) {
    fields[field.key] = defaultValueForField(field.type)
  }
  return {
    id: `${collection.slug}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    slug,
    title,
    publishedAt: new Date().toISOString().slice(0, 10),
    summary: '',
    body: 'Write your Markdown content here.',
    fields,
  }
}

export function upsertCmsItem(collection: CmsCollection, rawItem: CmsItem): CmsCollection {
  const sanitizedFields: Record<string, CmsFieldValue> = {}
  for (const field of collection.fields) {
    if (FORBIDDEN_KEYS.has(field.key)) continue
    sanitizedFields[field.key] = coerceFieldValue(field.type, rawItem.fields[field.key])
  }
  const slug = slugifyCmsKey(rawItem.slug || rawItem.title, 'entry')
  const normalized: CmsItem = {
    id: rawItem.id || `${collection.slug}-${Date.now().toString(36)}`,
    slug,
    title: rawItem.title.trim() || 'Untitled Entry',
    publishedAt: /^\d{4}-\d{2}-\d{2}/.test(rawItem.publishedAt)
      ? rawItem.publishedAt.slice(0, 10)
      : new Date().toISOString().slice(0, 10),
    summary: (rawItem.summary ?? '').trim(),
    body: rawItem.body ?? '',
    fields: sanitizedFields,
  }
  const exists = collection.items.some(item => item.id === normalized.id)
  return {
    ...collection,
    items: exists
      ? collection.items.map(item => (item.id === normalized.id ? normalized : item))
      : [normalized, ...collection.items],
  }
}

export function deleteCmsItem(collection: CmsCollection, itemId: string): CmsCollection {
  return {
    ...collection,
    items: collection.items.filter(item => item.id !== itemId),
  }
}

// ── Markdown Frontmatter + Body Serialization & Parsing ─────────────────────

function formatFrontmatterValue(value: CmsFieldValue): string {
  if (typeof value === 'boolean' || typeof value === 'number') return String(value)
  if (Array.isArray(value)) {
    return `[${value.map(v => JSON.stringify(v)).join(', ')}]`
  }
  const text = String(value ?? '')
  if (/[:#\n"'[\]{}]/.test(text) || text.trim() !== text) {
    return JSON.stringify(text)
  }
  return text
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    if (trimmed.startsWith('"')) {
      try {
        return String(JSON.parse(trimmed))
      } catch {
        return trimmed.slice(1, -1)
      }
    }
    return trimmed.slice(1, -1)
  }
  return trimmed
}

export function itemToMarkdownDocument(collection: CmsCollection, item: CmsItem): string {
  const lines: string[] = [
    '---',
    `title: ${formatFrontmatterValue(item.title)}`,
    `slug: ${formatFrontmatterValue(item.slug)}`,
    `publishedAt: ${formatFrontmatterValue(item.publishedAt)}`,
    `summary: ${formatFrontmatterValue(item.summary)}`,
  ]
  for (const field of collection.fields) {
    const val = item.fields[field.key] ?? defaultValueForField(field.type)
    lines.push(`${field.key}: ${formatFrontmatterValue(val)}`)
  }
  lines.push('---', '', item.body)
  return `${lines.join('\n')}\n`
}

export function parseMarkdownDocument(
  raw: string,
  collection: CmsCollection,
  existingId?: string,
): CmsItem {
  const normalized = (raw || '').replace(/\r\n?/g, '\n')
  const frontmatter: Record<string, string> = {}
  let body = normalized.trim()

  const fmMatch = /^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/.exec(normalized.trimStart())
  if (fmMatch) {
    const fmBlock = fmMatch[1]!
    body = (fmMatch[2] ?? '').replace(/^\n+/, '').trimEnd()
    for (const line of fmBlock.split('\n')) {
      const m = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim())
      if (!m) continue
      const key = m[1]!.trim()
      if (FORBIDDEN_KEYS.has(key)) continue
      frontmatter[key] = m[2]!.trim()
    }
  }

  const title = unquoteYamlScalar(frontmatter.title ?? '') || 'Untitled Entry'
  const slug = slugifyCmsKey(unquoteYamlScalar(frontmatter.slug ?? '') || title, 'entry')
  const publishedAt =
    unquoteYamlScalar(frontmatter.publishedAt ?? frontmatter.date ?? '') ||
    new Date().toISOString().slice(0, 10)
  const summary = unquoteYamlScalar(frontmatter.summary ?? '')

  const fields: Record<string, CmsFieldValue> = {}
  for (const field of collection.fields) {
    const rawVal = frontmatter[field.key]
    if (rawVal !== undefined) {
      fields[field.key] = coerceFieldValue(
        field.type,
        field.type === 'tags' ? rawVal : unquoteYamlScalar(rawVal),
      )
    } else {
      fields[field.key] = defaultValueForField(field.type)
    }
  }

  return {
    id: existingId || `${collection.slug}-${Date.now().toString(36)}`,
    slug,
    title,
    publishedAt: /^\d{4}-\d{2}-\d{2}/.test(publishedAt)
      ? publishedAt.slice(0, 10)
      : new Date().toISOString().slice(0, 10),
    summary,
    body,
    fields,
  }
}

// ── JSON Import / Export ────────────────────────────────────────────────────

export function exportCollectionJson(collection: CmsCollection): string {
  return `${JSON.stringify(collection, null, 2)}\n`
}

export function importCollectionJson(
  rawJson: string,
  targetCollection?: CmsCollection,
): { collection?: CmsCollection; importedCount: number; error?: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch (err) {
    return {
      importedCount: 0,
      error: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    }
  }

  // Case 1: Array of items imported into targetCollection
  if (Array.isArray(parsed)) {
    if (!targetCollection) {
      return { importedCount: 0, error: 'Select a target collection before importing an item array.' }
    }
    let next = targetCollection
    let count = 0
    for (const rawEntry of parsed) {
      if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) continue
      const entry = rawEntry as Record<string, unknown>
      const rawFields =
        entry.fields && typeof entry.fields === 'object' && !Array.isArray(entry.fields)
          ? (entry.fields as Record<string, unknown>)
          : entry
      const fields: Record<string, CmsFieldValue> = {}
      for (const field of targetCollection.fields) {
        fields[field.key] = coerceFieldValue(field.type, rawFields[field.key])
      }
      const title = typeof entry.title === 'string' && entry.title.trim() ? entry.title.trim() : `Imported Item ${count + 1}`
      const item: CmsItem = {
        id:
          typeof entry.id === 'string' && entry.id.trim()
            ? entry.id.trim()
            : `${targetCollection.slug}-imp-${count + 1}-${Date.now().toString(36)}`,
        slug: slugifyCmsKey(typeof entry.slug === 'string' ? entry.slug : title, `item-${count + 1}`),
        title,
        publishedAt:
          typeof entry.publishedAt === 'string'
            ? entry.publishedAt
            : typeof entry.date === 'string'
              ? entry.date
              : new Date().toISOString().slice(0, 10),
        summary: typeof entry.summary === 'string' ? entry.summary : '',
        body: typeof entry.body === 'string' ? entry.body : '',
        fields,
      }
      next = upsertCmsItem(next, item)
      count += 1
    }
    return { collection: next, importedCount: count }
  }

  // Case 2: Full CmsCollection object
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>
    if (typeof obj.name !== 'string' || !obj.name.trim()) {
      return { importedCount: 0, error: 'Collection JSON must include a non-empty "name" string.' }
    }
    const slug = slugifyCmsKey(typeof obj.slug === 'string' ? obj.slug : obj.name, 'collection')
    const rawFields = Array.isArray(obj.fields) ? obj.fields : []
    const fields: CmsFieldDef[] = rawFields
      .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object' && !Array.isArray(f)))
      .map((f, idx) => {
        const key = normalizeFieldKey(String(f.key ?? f.name ?? `field_${idx + 1}`), `field_${idx + 1}`)
        const typeStr = String(f.type ?? 'text')
        const type: CmsFieldType = (CMS_FIELD_TYPES as readonly string[]).includes(typeStr)
          ? (typeStr as CmsFieldType)
          : 'text'
        return {
          id: typeof f.id === 'string' && f.id ? f.id : `f-${slug}-${key}-${idx}`,
          key,
          label: typeof f.label === 'string' && f.label.trim() ? f.label.trim() : key,
          type,
          ...(f.required ? { required: true } : {}),
        }
      })

    const templateKind: CmsTemplateKind =
      obj.templateKind === 'blog' || obj.templateKind === 'docs' || obj.templateKind === 'catalog'
        ? obj.templateKind
        : 'custom'

    let col: CmsCollection = {
      id: typeof obj.id === 'string' && obj.id ? obj.id : `col-${slug}-${Date.now().toString(36)}`,
      slug,
      name: obj.name.trim(),
      description: typeof obj.description === 'string' ? obj.description.trim() : '',
      templateKind,
      fields,
      items: [],
    }
    const rawItems = Array.isArray(obj.items) ? obj.items : []
    const importedItems: CmsItem[] = []
    let count = 0
    for (const rawEntry of rawItems) {
      if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) continue
      const entry = rawEntry as Record<string, unknown>
      const rawItemFields =
        entry.fields && typeof entry.fields === 'object' && !Array.isArray(entry.fields)
          ? (entry.fields as Record<string, unknown>)
          : entry
      const itemFields: Record<string, CmsFieldValue> = {}
      for (const field of col.fields) {
        itemFields[field.key] = coerceFieldValue(field.type, rawItemFields[field.key])
      }
      const title = typeof entry.title === 'string' && entry.title.trim() ? entry.title.trim() : `Item ${count + 1}`
      const publishedAt =
        typeof entry.publishedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(entry.publishedAt)
          ? entry.publishedAt.slice(0, 10)
          : new Date().toISOString().slice(0, 10)
      // Preserve saved item ordering across manifest serialize/parse round-trips.
      importedItems.push({
        id: typeof entry.id === 'string' && entry.id ? entry.id : `${slug}-${count + 1}`,
        slug: slugifyCmsKey(typeof entry.slug === 'string' ? entry.slug : title, `item-${count + 1}`),
        title,
        publishedAt,
        summary: typeof entry.summary === 'string' ? entry.summary.trim() : '',
        body: typeof entry.body === 'string' ? entry.body : '',
        fields: itemFields,
      })
      count += 1
    }
    col = { ...col, items: importedItems }
    return { collection: col, importedCount: count }
  }

  return { importedCount: 0, error: 'Expected a collection object or an array of collection items.' }
}

/** Safely parse `manifest.cmsCollections` from `site.json`. */
export function parseCmsCollectionsManifest(raw: unknown): CmsCollection[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const valid: CmsCollection[] = []
  for (const entry of raw) {
    const res = importCollectionJson(JSON.stringify(entry))
    if (res.collection) valid.push(res.collection)
  }
  return valid.length ? valid : undefined
}

// ── Collection HTML Rendering & Page Binding ────────────────────────────────

function renderFieldMetaHtml(field: CmsFieldDef, value: CmsFieldValue | undefined): string {
  if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) return ''
  const label = escapeHtml(field.label)
  switch (field.type) {
    case 'boolean':
      return `<span class="ps-cms-pill">${label}: ${value ? 'Yes' : 'No'}</span>`
    case 'number':
      return `<span class="ps-cms-meta-item"><strong>${label}:</strong> ${escapeHtml(String(value))}</span>`
    case 'date':
      return `<time class="ps-cms-meta-item" datetime="${escapeHtml(String(value))}">${escapeHtml(String(value))}</time>`
    case 'url': {
      const safe = sanitizeCmsUrl(String(value))
      if (!safe) return ''
      return `<a class="ps-cms-link" href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${label}</a>`
    }
    case 'tags': {
      const tags = Array.isArray(value) ? value : []
      return `<span class="ps-cms-tags">${tags
        .map(tag => `<span class="ps-cms-tag">${escapeHtml(tag)}</span>`)
        .join('')}</span>`
    }
    case 'markdown':
      return `<div class="ps-cms-field-md">${renderSafeMarkdown(String(value))}</div>`
    case 'text':
    default:
      return `<span class="ps-cms-meta-item"><strong>${label}:</strong> ${escapeHtml(String(value))}</span>`
  }
}

export function renderCollectionSectionHtml(
  collection: CmsCollection,
  options: {
    layout: CmsLayoutMode
    itemSlug?: string
    heading?: string
    maxItems?: number
    linkToDetailPages?: boolean
  },
): string {
  const { layout, itemSlug, maxItems, linkToDetailPages = false } = options
  const heading = escapeHtml((options.heading || collection.name).trim() || collection.name)
  const desc = collection.description.trim()
    ? `<p class="ps-cms-lead">${escapeHtml(collection.description.trim())}</p>`
    : ''
  const items =
    typeof maxItems === 'number' && maxItems > 0
      ? collection.items.slice(0, maxItems)
      : collection.items

  const safeSlug = escapeHtml(collection.slug)
  const startMarker = `<!-- cms-collection:start:${collection.slug}:${layout} -->`
  const endMarker = `<!-- cms-collection:end:${collection.slug} -->`

  if (layout === 'detail') {
    const item = items.find(i => i.slug === itemSlug) ?? items[0]
    if (!item) {
      return `${startMarker}\n<section class="ps-cms-section" data-cms-collection="${safeSlug}" data-cms-layout="detail"><div class="ps-cms-inner"><h2>${heading}</h2><p class="ps-cms-empty">No items in this collection yet.</p></div></section>\n${endMarker}`
    }
    const metaHtml = collection.fields
      .filter(f => f.type !== 'markdown')
      .map(f => renderFieldMetaHtml(f, item.fields[f.key]))
      .filter(Boolean)
      .join(' ')
    const extraMdHtml = collection.fields
      .filter(f => f.type === 'markdown')
      .map(f => renderFieldMetaHtml(f, item.fields[f.key]))
      .filter(Boolean)
      .join('\n')
    const bodyHtml = renderSafeMarkdown(item.body)
    const html = `<section class="ps-cms-section" data-cms-collection="${safeSlug}" data-cms-layout="detail" data-cms-item="${escapeHtml(item.slug)}">
  <article class="ps-cms-inner ps-cms-detail">
    <p class="ps-cms-kicker">${heading} · <time datetime="${escapeHtml(item.publishedAt)}">${escapeHtml(item.publishedAt)}</time></p>
    <h2 class="ps-cms-detail-title">${escapeHtml(item.title)}</h2>
    ${item.summary ? `<p class="ps-cms-lead">${escapeHtml(item.summary)}</p>` : ''}
    ${metaHtml ? `<div class="ps-cms-meta">${metaHtml}</div>` : ''}
    <div class="ps-cms-prose">
${bodyHtml}
    </div>
    ${extraMdHtml ? `<aside class="ps-cms-note">${extraMdHtml}</aside>` : ''}
  </article>
</section>`
    return `${startMarker}\n${sanitizeRenderedHtml(html)}\n${endMarker}`
  }

  if (layout === 'list') {
    const rows = items
      .map(item => {
        const detailHref = linkToDetailPages ? `/${collection.slug}/${item.slug}.html` : `#${collection.slug}-${item.slug}`
        const metaBits = collection.fields
          .filter(f => f.type === 'text' || f.type === 'number' || f.type === 'tags')
          .slice(0, 3)
          .map(f => renderFieldMetaHtml(f, item.fields[f.key]))
          .filter(Boolean)
          .join(' ')
        return `    <li class="ps-cms-list-row" id="${escapeHtml(`${collection.slug}-${item.slug}`)}">
      <div class="ps-cms-list-head">
        <time class="ps-cms-date" datetime="${escapeHtml(item.publishedAt)}">${escapeHtml(item.publishedAt)}</time>
        <a class="ps-cms-list-title" href="${escapeHtml(detailHref)}">${escapeHtml(item.title)}</a>
      </div>
      ${item.summary ? `<p class="ps-cms-summary">${escapeHtml(item.summary)}</p>` : ''}
      ${metaBits ? `<div class="ps-cms-meta">${metaBits}</div>` : ''}
    </li>`
      })
      .join('\n')

    const html = `<section class="ps-cms-section" data-cms-collection="${safeSlug}" data-cms-layout="list">
  <div class="ps-cms-inner">
    <div class="ps-cms-head">
      <h2>${heading}</h2>
      ${desc}
    </div>
    <ul class="ps-cms-list">
${rows || '      <li class="ps-cms-empty">No entries yet.</li>'}
    </ul>
  </div>
</section>`
    return `${startMarker}\n${sanitizeRenderedHtml(html)}\n${endMarker}`
  }

  // Default: cards grid
  const cards = items
    .map(item => {
      const detailHref = linkToDetailPages ? `/${collection.slug}/${item.slug}.html` : `#${collection.slug}-${item.slug}`
      const metaBits = collection.fields
        .filter(f => f.type !== 'markdown' && f.type !== 'url')
        .slice(0, 4)
        .map(f => renderFieldMetaHtml(f, item.fields[f.key]))
        .filter(Boolean)
        .join(' ')
      return `    <article class="ps-cms-card" id="${escapeHtml(`${collection.slug}-${item.slug}`)}">
      <time class="ps-cms-date" datetime="${escapeHtml(item.publishedAt)}">${escapeHtml(item.publishedAt)}</time>
      <h3 class="ps-cms-card-title"><a href="${escapeHtml(detailHref)}">${escapeHtml(item.title)}</a></h3>
      ${item.summary ? `<p class="ps-cms-summary">${escapeHtml(item.summary)}</p>` : ''}
      ${metaBits ? `<div class="ps-cms-meta">${metaBits}</div>` : ''}
    </article>`
    })
    .join('\n')

  const html = `<section class="ps-cms-section" data-cms-collection="${safeSlug}" data-cms-layout="cards">
  <div class="ps-cms-inner">
    <div class="ps-cms-head">
      <h2>${heading}</h2>
      ${desc}
    </div>
    <div class="ps-cms-grid">
${cards || '      <p class="ps-cms-empty">No entries yet.</p>'}
    </div>
  </div>
</section>`
  return `${startMarker}\n${sanitizeRenderedHtml(html)}\n${endMarker}`
}

export const CMS_COLLECTION_CSS = `${CMS_STYLES_START}
.ps-cms-section {
  padding: clamp(28px, 5vw, 64px) var(--gutter, 20px);
  border-top: 1px solid var(--line, rgba(20, 23, 26, 0.14));
  box-sizing: border-box;
  max-width: 100%;
}
.ps-cms-inner {
  max-width: min(1120px, 100%);
  margin: 0 auto;
}
.ps-cms-head {
  margin-bottom: 24px;
}
.ps-cms-head h2 {
  margin: 0 0 8px;
  font-size: clamp(1.4rem, 2.6vw, 2rem);
  line-height: 1.18;
  color: var(--ink, #14171a);
}
.ps-cms-lead {
  margin: 0;
  color: var(--ink-soft, #474c54);
  max-width: 65ch;
}
.ps-cms-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
  gap: 18px;
}
.ps-cms-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 18px;
  border: 1px solid var(--line, rgba(20, 23, 26, 0.14));
  border-radius: var(--radius, 3px);
  background: var(--surface, #f6f7f8);
  min-width: 0;
}
.ps-cms-card-title {
  margin: 0;
  font-size: 1.125rem;
  line-height: 1.3;
}
.ps-cms-card-title a,
.ps-cms-list-title,
.ps-cms-link {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--ink, #14171a);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.ps-cms-date {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 0.8125rem;
  color: var(--ink-soft, #474c54);
}
.ps-cms-summary {
  margin: 0;
  color: var(--ink-soft, #474c54);
  line-height: 1.55;
}
.ps-cms-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
  font-size: 0.875rem;
  color: var(--ink-soft, #474c54);
}
.ps-cms-tags {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
}
.ps-cms-tag,
.ps-cms-pill {
  padding: 2px 8px;
  border: 1px solid var(--line, rgba(20, 23, 26, 0.14));
  border-radius: var(--radius, 3px);
  font-size: 0.8125rem;
  background: var(--ground, #ffffff);
  color: var(--ink, #14171a);
}
.ps-cms-list {
  list-style: none;
  margin: 0;
  padding: 0;
  border-top: 1px solid var(--line, rgba(20, 23, 26, 0.14));
}
.ps-cms-list-row {
  padding: 16px 0;
  border-bottom: 1px solid var(--line, rgba(20, 23, 26, 0.14));
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ps-cms-list-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 16px;
}
.ps-cms-list-title {
  font-weight: 700;
  font-size: 1.0625rem;
}
.ps-cms-detail {
  max-width: min(68ch, 100%);
}
.ps-cms-kicker {
  margin: 0 0 8px;
  font-size: 0.8125rem;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--ink-soft, #474c54);
}
.ps-cms-detail-title {
  margin: 0 0 12px;
  font-size: clamp(1.6rem, 3.2vw, 2.35rem);
  line-height: 1.15;
}
.ps-cms-prose {
  margin-top: 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  line-height: 1.65;
}
.ps-cms-prose img,
.ps-cms-inline-img {
  max-width: 100%;
  height: auto;
  display: block;
}
.ps-cms-code {
  overflow-x: auto;
  max-width: 100%;
  padding: 14px 16px;
  border: 1px solid var(--line, rgba(20, 23, 26, 0.14));
  background: var(--surface, #f6f7f8);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 0.875rem;
}
.ps-cms-note {
  margin-top: 20px;
  padding: 12px 14px;
  border-left: 3px solid var(--accent, #b3546c);
  background: var(--surface, #f6f7f8);
}
${CMS_STYLES_END}`

export function withCmsStyles(css: string): string {
  const start = css.indexOf(CMS_STYLES_START)
  const end = css.indexOf(CMS_STYLES_END)
  if (start >= 0 && end > start) {
    const before = css.slice(0, start).replace(/\s+$/, '')
    const after = css.slice(end + CMS_STYLES_END.length).replace(/^\s+/, '')
    return [before, CMS_COLLECTION_CSS, after].filter(Boolean).join('\n\n') + '\n'
  }
  const foundationEndIdx = css.indexOf(FOUNDATION_END)
  if (foundationEndIdx >= 0) {
    const splitAt = foundationEndIdx + FOUNDATION_END.length
    const before = css.slice(0, splitAt)
    const after = css.slice(splitAt).replace(/^\s+/, '')
    return [before, CMS_COLLECTION_CSS, after].filter(Boolean).join('\n\n') + '\n'
  }
  return `${css.replace(/\s+$/, '')}\n\n${CMS_COLLECTION_CSS}\n`
}

/** Locate the last real closing tag (`</main>` or `</body>`) outside `<script>`, `<style>`, and comments. */
function findClosingTagIndexOutsideScripts(html: string, tagName: 'main' | 'body'): number {
  const tokenRe =
    /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|(<\/(main|body)\s*>)/gi
  let lastIdx = -1
  let m: RegExpExecArray | null
  while ((m = tokenRe.exec(html)) !== null) {
    if (m[2] && m[2].toLowerCase() === tagName) {
      lastIdx = m.index
    }
  }
  return lastIdx
}

export function bindCollectionToPage(
  document: SiteDocument,
  pagePath: string,
  collection: CmsCollection,
  options: {
    layout: CmsLayoutMode
    itemSlug?: string
    heading?: string
    maxItems?: number
    linkToDetailPages?: boolean
  },
): SiteDocument {
  const html = document.pages[pagePath]
  if (html === undefined) return document

  const rendered = renderCollectionSectionHtml(collection, options)
  const escapedSlug = collection.slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const existingRe = new RegExp(
    `<!-- cms-collection:start:${escapedSlug}:[a-z]+ -->[\\s\\S]*?<!-- cms-collection:end:${escapedSlug} -->`,
    'i',
  )

  let nextHtml: string
  if (existingRe.test(html)) {
    nextHtml = html.replace(existingRe, () => rendered)
  } else {
    const mainClose = findClosingTagIndexOutsideScripts(html, 'main')
    const bodyClose = mainClose === -1 ? findClosingTagIndexOutsideScripts(html, 'body') : -1
    const insertAt = mainClose !== -1 ? mainClose : bodyClose
    if (insertAt !== -1) {
      nextHtml = `${html.slice(0, insertAt)}\n${rendered}\n${html.slice(insertAt)}`
    } else {
      nextHtml = `${html}\n${rendered}\n`
    }
  }

  return {
    ...document,
    pages: {
      ...document.pages,
      [pagePath]: nextHtml,
    },
    styles: withCmsStyles(document.styles),
  }
}

export interface DetailPageConflictSummary {
  existingPaths: string[]
  duplicateSlugs: string[]
}

export function previewCollectionDetailPageConflicts(
  document: SiteDocument,
  collection: CmsCollection,
): DetailPageConflictSummary {
  const existingPaths: string[] = []
  const duplicateSlugs: string[] = []
  const seen = new Set<string>()
  for (const item of collection.items) {
    const slug = slugifyCmsKey(item.slug || item.title, 'entry')
    if (seen.has(slug)) {
      if (!duplicateSlugs.includes(slug)) duplicateSlugs.push(slug)
      continue
    }
    seen.add(slug)
    const pagePath = `${collection.slug}/${slug}.html`
    if (Object.hasOwn(document.pages, pagePath)) {
      existingPaths.push(pagePath)
    }
  }
  return { existingPaths, duplicateSlugs }
}

export function generateCollectionDetailPages(
  document: SiteDocument,
  collection: CmsCollection,
  options: { overwrite?: boolean } = {},
): SiteDocument {
  const { overwrite = false } = options
  const nextPages = { ...document.pages }
  const nextManifestPages = [...document.manifest.pages]
  const seenSlugs = new Set<string>()

  for (const item of collection.items) {
    const slug = slugifyCmsKey(item.slug || item.title, 'entry')
    if (seenSlugs.has(slug)) continue
    seenSlugs.add(slug)
    const pagePath = `${collection.slug}/${slug}.html`
    if (!overwrite && Object.hasOwn(document.pages, pagePath)) {
      continue
    }
    const up = relativePrefix(pagePath)
    const base = starterPageHtml(`${item.title} · ${collection.name}`, pagePath)
    const detailSection = renderCollectionSectionHtml(collection, {
      layout: 'detail',
      itemSlug: item.slug,
    })
    const backLink = `<p class="ps-cms-back"><a class="ps-cms-link" href="${up}index.html">← Back to ${escapeHtml(document.title || 'Home')}</a></p>`
    const fullHtml = base.replace(
      /<main class="page">[\s\S]*?<\/main>/i,
      () =>
        `<main class="page" data-cms-generated="${escapeHtml(collection.slug)}">\n      ${backLink}\n      <h1>${escapeHtml(item.title)}</h1>\n${detailSection}\n    </main>`,
    )
    nextPages[pagePath] = fullHtml
    if (!nextManifestPages.includes(pagePath)) {
      nextManifestPages.push(pagePath)
    }
  }

  return {
    ...document,
    pages: nextPages,
    styles: withCmsStyles(document.styles),
    manifest: {
      ...document.manifest,
      pages: nextManifestPages,
    },
  }
}

// ── Static RSS 2.0 & Sitemap 0.9 XML Generation ─────────────────────────────

/** Strict XML 1.0 character escaping + illegal control/non-character stripping. */
export function escapeXmlStrict(value: string): string {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function cleanFeedBaseUrl(baseUrl: string): string {
  const cleaned = (baseUrl || '').replace(/[\r\n\u0000-\u001f]+/g, '').trim()
  try {
    const parsed = new URL(cleaned)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return 'https://yoursite.example'
    return parsed.href.replace(/\/+$/, '')
  } catch {
    return 'https://yoursite.example'
  }
}

function toRfc822Date(isoDate: string): string {
  const parsed = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`)
  return Number.isNaN(parsed.getTime()) ? new Date(0).toUTCString() : parsed.toUTCString()
}

function resolveCmsItemPublicUrl(
  document: SiteDocument,
  collection: CmsCollection,
  item: CmsItem,
  root: string,
  onlyEmittedPages: boolean,
): string | null {
  const detailPath = `${collection.slug}/${item.slug}.html`
  if (Object.hasOwn(document.pages, detailPath)) {
    return `${root}/${encodeURIComponent(collection.slug)}/${encodeURIComponent(item.slug)}.html`
  }
  // Only qualify an item on a bound page if that SPECIFIC item is actually rendered in the page HTML
  const colMarker = `data-cms-collection="${escapeHtml(collection.slug)}"`
  const itemAnchorId = `${collection.slug}-${item.slug}`
  const cardOrRowMarker = `id="${escapeHtml(itemAnchorId)}"`
  const detailItemMarker = `data-cms-item="${escapeHtml(item.slug)}"`
  for (const [pagePath, html] of Object.entries(document.pages)) {
    if (pagePath.toLowerCase() === '404.html') continue
    if (!html.includes(colMarker)) continue
    if (html.includes(cardOrRowMarker)) {
      return `${root}${urlPathFor(pagePath)}#${encodeURIComponent(itemAnchorId)}`
    }
    if (html.includes(detailItemMarker)) {
      return `${root}${urlPathFor(pagePath)}`
    }
  }
  if (onlyEmittedPages) return null
  return `${root}/${encodeURIComponent(collection.slug)}/${encodeURIComponent(item.slug)}.html`
}

export function generateRssXml(
  document: SiteDocument,
  collections: readonly CmsCollection[],
  baseUrl: string,
  options: { onlyEmittedPages?: boolean } = {},
): string {
  const { onlyEmittedPages = false } = options
  const root = cleanFeedBaseUrl(baseUrl)
  const channelTitle = escapeXmlStrict(document.title || document.manifest.title || 'PureSite')
  const channelDesc = escapeXmlStrict(
    document.manifest.brief || `Latest entries published from ${document.title || 'PureSite'}.`,
  )
  const feedUrl = `${root}/rss.xml`

  const entries = collections
    .flatMap(collection =>
      collection.items
        .map(item => {
          const link = resolveCmsItemPublicUrl(document, collection, item, root, onlyEmittedPages)
          return link
            ? { collection, item, link, sortKey: item.publishedAt || '1970-01-01' }
            : null
        })
        .filter((e): e is NonNullable<typeof e> => e !== null),
    )
    .sort((a, b) => b.sortKey.localeCompare(a.sortKey))

  const itemsXml = entries
    .map(({ collection, item, link }) => {
      // HTML-escape plain-text descriptions before XML serialization so RSS readers that render
      // `<description>` as HTML after XML decoding cannot interpret raw markup as active HTML.
      const rawDesc = item.summary || item.body.replace(/\s+/g, ' ').trim().slice(0, 240)
      const safeHtmlDesc = escapeHtml(rawDesc)
      const tags = Array.isArray(item.fields.tags) ? item.fields.tags : []
      const categories = [collection.name, ...tags]
        .filter(Boolean)
        .map(cat => `      <category>${escapeXmlStrict(cat)}</category>`)
        .join('\n')
      return `    <item>
      <title>${escapeXmlStrict(item.title)}</title>
      <link>${escapeXmlStrict(link)}</link>
      <guid isPermaLink="true">${escapeXmlStrict(link)}</guid>
      <pubDate>${escapeXmlStrict(toRfc822Date(item.publishedAt))}</pubDate>
      <description>${escapeXmlStrict(safeHtmlDesc)}</description>
${categories}
    </item>`
    })
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${channelTitle}</title>
    <link>${escapeXmlStrict(root)}/</link>
    <atom:link href="${escapeXmlStrict(feedUrl)}" rel="self" type="application/rss+xml" />
    <description>${channelDesc}</description>
    <language>en</language>
${itemsXml}
  </channel>
</rss>
`
}

export function generateCmsSitemapXml(
  document: SiteDocument,
  collections: readonly CmsCollection[],
  baseUrl: string,
  options: { onlyEmittedPages?: boolean } = {},
): string {
  const { onlyEmittedPages = false } = options
  const root = cleanFeedBaseUrl(baseUrl)
  const seen = new Set<string>()
  const entries: string[] = []

  // Index pages first (attaching lastmod if a page corresponds to a CMS detail page)
  const detailLastmod = new Map<string, string>()
  for (const collection of collections) {
    for (const item of collection.items) {
      if (/^\d{4}-\d{2}-\d{2}/.test(item.publishedAt)) {
        detailLastmod.set(`${collection.slug}/${item.slug}.html`, item.publishedAt.slice(0, 10))
      }
    }
  }

  for (const page of Object.keys(document.pages)) {
    if (page.toLowerCase() === '404.html') continue
    const loc = `${root}${urlPathFor(page)}`
    if (seen.has(loc)) continue
    seen.add(loc)
    const lm = detailLastmod.get(page)
    const lastmod = lm ? `\n    <lastmod>${escapeXmlStrict(lm)}</lastmod>` : ''
    entries.push(`  <url>\n    <loc>${escapeXmlStrict(loc)}</loc>${lastmod}\n  </url>`)
  }

  if (!onlyEmittedPages) {
    for (const collection of collections) {
      for (const item of collection.items) {
        const loc = `${root}/${encodeURIComponent(collection.slug)}/${encodeURIComponent(item.slug)}.html`
        if (seen.has(loc)) continue
        seen.add(loc)
        const lastmod = /^\d{4}-\d{2}-\d{2}/.test(item.publishedAt)
          ? `\n    <lastmod>${escapeXmlStrict(item.publishedAt.slice(0, 10))}</lastmod>`
          : ''
        entries.push(`  <url>\n    <loc>${escapeXmlStrict(loc)}</loc>${lastmod}\n  </url>`)
      }
    }
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('\n')}
</urlset>
`
}
