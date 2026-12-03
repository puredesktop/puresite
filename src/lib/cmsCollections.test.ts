import { describe, expect, it } from 'vitest'
import {
  addCmsField,
  bindCollectionToPage,
  CMS_FIELD_TYPES,
  CMS_STYLES_START,
  createBlankCmsItem,
  createCustomCmsCollection,
  createStarterCmsCollections,
  deleteCmsItem,
  escapeXmlStrict,
  exportCollectionJson,
  generateCmsSitemapXml,
  generateCollectionDetailPages,
  generateRssXml,
  importCollectionJson,
  itemToMarkdownDocument,
  parseMarkdownDocument,
  removeCmsField,
  renderCollectionSectionHtml,
  renderSafeMarkdown,
  sanitizeCmsUrl,
  sanitizeRenderedHtml,
  upsertCmsItem,
  validateCmsCollection,
} from './cmsCollections'
import { createDefaultSiteDocument, parseSiteManifest, serializeSiteManifest } from './siteDocument'

describe('Local Markdown / JSON Collections CMS', () => {
  it('provides pre-seeded Blog, Docs, and Catalog starter templates covering all 7 typed fields', () => {
    const starters = createStarterCmsCollections()
    expect(starters.map(c => c.slug)).toEqual(['blog', 'docs', 'catalog'])
    expect(starters.every(c => c.items.length >= 2)).toBe(true)

    const usedTypes = new Set(starters.flatMap(c => c.fields.map(f => f.type)))
    for (const fieldType of CMS_FIELD_TYPES) {
      expect(usedTypes.has(fieldType), `starter templates cover ${fieldType}`).toBe(true)
    }

    for (const col of starters) {
      expect(validateCmsCollection(col)).toEqual([])
    }
  })

  it('supports custom collection creation, field schema mutations, and item CRUD', () => {
    let col = createCustomCmsCollection({
      name: 'Case Studies',
      description: 'Client engineering engagements',
      fields: [
        { key: 'client', label: 'Client', type: 'text', required: true },
        { key: 'budget', label: 'Budget', type: 'number' },
      ],
    })
    expect(col.slug).toBe('case-studies')
    expect(col.fields).toHaveLength(2)

    col = addCmsField(col, { label: 'Launch Date', type: 'date' })
    col = addCmsField(col, { label: 'Published', type: 'boolean' })
    col = addCmsField(col, { label: 'Live URL', type: 'url' })
    col = addCmsField(col, { label: 'Topics', type: 'tags' })
    col = addCmsField(col, { label: 'Summary MD', type: 'markdown' })
    expect(col.fields.map(f => f.type)).toEqual([
      'text',
      'number',
      'date',
      'boolean',
      'url',
      'tags',
      'markdown',
    ])

    const blank = createBlankCmsItem(col, 'Zurich Tram Signage')
    col = upsertCmsItem(col, {
      ...blank,
      summary: 'Wayfinding redesign',
      body: '## Result\nReduced missed connections by **18%**.',
      fields: {
        client: 'VBZ',
        budget: 120000,
        launch_date: '2026-10-01',
        published: true,
        live_url: 'https://vbz.example.ch/signage',
        topics: ['transit', 'wayfinding'],
        summary_md: 'Verified on **390px** screens.',
      },
    })
    expect(col.items).toHaveLength(1)
    expect(col.items[0]!.fields.budget).toBe(120000)
    expect(col.items[0]!.fields.published).toBe(true)
    expect(col.items[0]!.fields.topics).toEqual(['transit', 'wayfinding'])

    col = removeCmsField(col, 'budget')
    expect(col.fields.some(f => f.key === 'budget')).toBe(false)
    expect(col.items[0]!.fields.budget).toBeUndefined()

    col = deleteCmsItem(col, blank.id)
    expect(col.items).toHaveLength(0)
  })

  it('roundtrips Markdown frontmatter + body and supports JSON import/export', () => {
    const blog = createStarterCmsCollections()[0]!
    const first = blog.items[0]!
    const md = itemToMarkdownDocument(blog, first)
    expect(md).toContain('---\n')
    expect(md).toContain(`title: ${first.title}`)
    expect(md).toContain('featured: true')

    const reparsed = parseMarkdownDocument(md, blog, first.id)
    expect(reparsed.title).toBe(first.title)
    expect(reparsed.slug).toBe(first.slug)
    expect(reparsed.fields.author).toBe('Clara Jensen')
    expect(reparsed.fields.read_minutes).toBe(5)
    expect(reparsed.fields.featured).toBe(true)
    expect(reparsed.fields.tags).toEqual(['typography', 'grid', 'accessibility'])
    expect(reparsed.body).toContain('Quiet geometry scales better')

    // JSON roundtrip (full collection)
    const exported = exportCollectionJson(blog)
    const importedFull = importCollectionJson(exported)
    expect(importedFull.error).toBeUndefined()
    expect(importedFull.collection?.slug).toBe('blog')
    expect(importedFull.importedCount).toBe(blog.items.length)

    // JSON array import into existing collection + prototype pollution guard
    const importedArray = importCollectionJson(
      JSON.stringify([
        {
          title: 'Imported Post',
          publishedAt: '2026-12-01',
          summary: 'From JSON',
          body: 'Hello **world**',
          author: 'Ada',
          read_minutes: '7',
          featured: 'true',
          tags: ['json', 'cms'],
          __proto__: { polluted: true },
        },
      ]),
      blog,
    )
    expect(importedArray.error).toBeUndefined()
    expect(importedArray.importedCount).toBe(1)
    const added = importedArray.collection!.items.find(i => i.title === 'Imported Post')!
    expect(added.fields.read_minutes).toBe(7)
    expect(added.fields.featured).toBe(true)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()

    // Invalid JSON reports clear error
    const bad = importCollectionJson('{bad json')
    expect(bad.error).toContain('Invalid JSON')
  })

  it('strictly blocks XSS vectors in URLs, Markdown, and rendered collection HTML', () => {
    expect(sanitizeCmsUrl('https://example.org/post')).toBe('https://example.org/post')
    expect(sanitizeCmsUrl('/docs/guide.html')).toBe('/docs/guide.html')
    expect(sanitizeCmsUrl('mailto:team@example.org')).toBe('mailto:team@example.org')
    expect(sanitizeCmsUrl('javascript:alert(1)')).toBe('')
    expect(sanitizeCmsUrl('JaVa\tScRiPt:alert(1)')).toBe('')
    expect(sanitizeCmsUrl('%6aavascript:alert(1)')).toBe('')
    expect(sanitizeCmsUrl('vbscript:msgbox(1)')).toBe('')
    expect(sanitizeCmsUrl('data:text/html,<script>alert(1)</script>')).toBe('')
    expect(sanitizeCmsUrl('//evil.example/payload.js')).toBe('')

    const hostileMd = [
      '# Title <script>alert("xss")</script>',
      '',
      '<img src=x onerror="alert(1)" />',
      '<svg onload=alert(2)></svg>',
      '[Click evil](javascript:alert(3))',
      '![Bad img](javascript:alert(4))',
      '[Safe link](https://example.org/ok)',
    ].join('\n')

    const html = renderSafeMarkdown(hostileMd)
    expect(html).not.toMatch(/<script\b/i)
    expect(html).not.toMatch(/<svg\b/i)
    expect(html).not.toMatch(/\sonerror\s*=/i)
    expect(html).not.toMatch(/\sonload\s*=/i)
    expect(html).not.toMatch(/javascript:/i)
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;')
    expect(html).toContain('<span>Click evil</span>')
    expect(html).toContain('href="https://example.org/ok"')

    // Defense-in-depth HTML sanitizer
    const dirty =
      '<div onclick="steal()"><script>evil()</script><a href="javascript:alert(1)">x</a><iframe src="https://x"></iframe><p>Safe</p></div>'
    const clean = sanitizeRenderedHtml(dirty)
    expect(clean).not.toMatch(/<script/i)
    expect(clean).not.toMatch(/<iframe/i)
    expect(clean).not.toMatch(/onclick/i)
    expect(clean).not.toMatch(/javascript:/i)
    expect(clean).toContain('<p>Safe</p>')
  })

  it('binds cards, list, and detail views into PureSite pages idempotently and generates detail pages', () => {
    const base = createDefaultSiteDocument()
    const blog = createStarterCmsCollections()[0]!

    const boundCards = bindCollectionToPage(base, 'index.html', blog, { layout: 'cards' })
    expect(boundCards.pages['index.html']).toContain('data-cms-collection="blog"')
    expect(boundCards.pages['index.html']).toContain('data-cms-layout="cards"')
    expect(boundCards.pages['index.html']).toContain('Swiss Grids on the Modern Web')
    expect(boundCards.styles).toContain(CMS_STYLES_START)

    // Re-binding replaces the existing collection section rather than duplicating it
    const boundList = bindCollectionToPage(boundCards, 'index.html', blog, { layout: 'list' })
    expect(boundList.pages['index.html']).toContain('data-cms-layout="list"')
    expect(boundList.pages['index.html']).not.toContain('data-cms-layout="cards"')
    expect(boundList.styles.split(CMS_STYLES_START).length - 1).toBe(1)

    const detailHtml = renderCollectionSectionHtml(blog, {
      layout: 'detail',
      itemSlug: 'swiss-grids-on-the-modern-web',
    })
    expect(detailHtml).toContain('data-cms-layout="detail"')
    expect(detailHtml).toContain('Quiet geometry scales better')

    const withDetails = generateCollectionDetailPages(boundList, blog)
    expect(withDetails.pages['blog/swiss-grids-on-the-modern-web.html']).toBeDefined()
    expect(withDetails.pages['blog/swiss-grids-on-the-modern-web.html']).toContain(
      'href="../styles/site.css"',
    )
    expect(withDetails.manifest.pages).toContain('blog/swiss-grids-on-the-modern-web.html')

    // SiteManifest persists cmsCollections cleanly
    const serialized = serializeSiteManifest({
      ...withDetails.manifest,
      cmsCollections: [blog],
    })
    const parsedManifest = parseSiteManifest(serialized)
    expect(parsedManifest.cmsCollections).toHaveLength(1)
    expect(parsedManifest.cmsCollections![0]!.slug).toBe('blog')
  })

  it('generates strictly escaped rss.xml and sitemap.xml from collections and pages', () => {
    const doc = createDefaultSiteDocument()
    doc.title = 'AT&T <Studio> "Docs"'
    const col = createCustomCmsCollection({
      name: 'Notes & Updates',
      slug: 'notes',
      fields: [{ key: 'tags', label: 'Tags', type: 'tags' }],
    })
    const withEntry = upsertCmsItem(col, {
      id: 'n1',
      slug: 'xml-escaping-test',
      title: 'Tom & Jerry <v2> "Edition" \'Alpha\'',
      publishedAt: '2026-12-02',
      summary: 'Checks ]]> & <xml> \u0007 control chars',
      body: 'Body text',
      fields: { tags: ['R&D', '<tag>'] },
    })

    expect(escapeXmlStrict('a&b<c>d"e\'f\u0000\u0007')).toBe('a&amp;b&lt;c&gt;d&quot;e&apos;f')

    const rss = generateRssXml(doc, [withEntry], 'https://studio.example.org/')
    expect(rss).toContain('<?xml version="1.0" encoding="UTF-8"?>')
    expect(rss).toContain('<rss version="2.0"')
    expect(rss).toContain('<title>AT&amp;T &lt;Studio&gt; &quot;Docs&quot;</title>')
    expect(rss).toContain('<title>Tom &amp; Jerry &lt;v2&gt; &quot;Edition&quot; &apos;Alpha&apos;</title>')
    expect(rss).toContain('Checks ]]&gt; &amp; &lt;xml&gt;')
    expect(rss).toContain('<category>R&amp;D</category>')
    expect(rss).toContain('<category>&lt;tag&gt;</category>')
    expect(rss).not.toContain('\u0007')

    const sitemap = generateCmsSitemapXml(doc, [withEntry], 'https://studio.example.org/')
    expect(sitemap).toContain('<loc>https://studio.example.org/</loc>')
    expect(sitemap).toContain('<loc>https://studio.example.org/notes/xml-escaping-test.html</loc>')
    expect(sitemap).toContain('<lastmod>2026-12-02</lastmod>')
  })
})
