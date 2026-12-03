// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyAllSafeAutoFixes, applyAutoFix } from '../lib/autoFixAudit'
import { bindCollectionToPage, generateCollectionDetailPages } from '../lib/cmsCollections'
import { orderedPages, type SiteDocument } from '../lib/siteDocument'
import { createSiteFromTemplate } from '../lib/siteTemplates'
import { SiteBoardView } from './SiteBoardView'

vi.mock('./PageFrame', () => ({
  PageFrame: ({ width, height }: { width: number; height: number }) => (
    <div data-testid={`page-frame-${width}`} data-width={width} data-height={height} />
  ),
}))

vi.mock('../bridge/platformBridge', () => ({
  fetchLivePage: vi.fn(async () => null),
  bridge: { call: vi.fn(async () => ({})) },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLDivElement

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

function StatefulBoard({ initialSite }: { initialSite: SiteDocument }) {
  const [site, setSite] = useState<SiteDocument>(initialSite)
  const [selectedPage, setSelectedPage] = useState('index.html')
  const noop = () => {}

  return (
    <SiteBoardView
      document={site}
      pages={orderedPages(site)}
      material={[]}
      previews={{}}
      collections={[]}
      dataProvider={undefined}
      onAddFormForCollection={noop}
      onDeleteCollection={noop}
      selectedPage={selectedPage}
      pageSelection={[]}
      onPageSelection={noop}
      selection={null}
      findings={[]}
      verification={{ state: 'verified', reasons: [], pages: {} }}
      onRecheck={noop}
      revisions={[]}
      onRestoreRevision={noop}
      statusAction={null}
      status=""
      asking={false}
      viewport="desktop"
      onViewport={noop}
      onPreviewViewport={noop}
      onSelectPage={setSelectedPage}
      onSelectElement={noop}
      onEditElement={noop}
      onAddPage={noop}
      onBuildPromise={noop}
      onRepointPromise={noop}
      onUnlinkPromise={noop}
      onBuildAllPromises={noop}
      onLinkSelection={noop}
      onSetGoal={noop}
      onDeletePage={noop}
      onMovePage={noop}
      onSetPageTitle={noop}
      onSetElementText={noop}
      onSetElementSrc={noop}
      onAddFiles={noop}
      onSetRole={noop}
      onDescribe={noop}
      onRenameFile={noop}
      onUseFileInstead={noop}
      onDescribeAll={noop}
      describing={false}
      onAsk={noop}
      onOpenHtml={noop}
      onOpenInBrowser={noop}
      onPublish={noop}
      onExport={noop}
      exporting={false}
      brandChip={null}
      onOpenBrand={noop}
      onSaveCmsCollections={next =>
        setSite(cur => ({ ...cur, manifest: { ...cur.manifest, cmsCollections: next } }))
      }
      onBindCmsCollection={(col, opts) =>
        setSite(cur => bindCollectionToPage(cur, opts.page, col, opts))
      }
      onGenerateCmsDetailPages={col =>
        setSite(cur => generateCollectionDetailPages(cur, col))
      }
      onApplyAutoFixIssue={issue => setSite(cur => applyAutoFix(cur, issue))}
      onApplyAllAutoFixes={(page, reads) =>
        setSite(cur => applyAllSafeAutoFixes(cur, page, reads).document)
      }
    />
  )
}

describe('Phase 12 Track C UI: Collections CMS + Live Desktop/Mobile Auto-Fix Audit', () => {
  it('opens Collections CMS with Blog/Docs/Catalog templates, binds into page, and previews RSS & Sitemap XML', async () => {
    const site = createSiteFromTemplate('studio-agency')
    await act(async () => {
      root.render(<StatefulBoard initialSite={site} />)
    })

    const colBtn = host.querySelector<HTMLButtonElement>('[data-testid="toolbar-collections-btn"]')!
    expect(colBtn).not.toBeNull()
    await act(async () => {
      colBtn.click()
    })

    const drawer = host.querySelector('[data-testid="collections-cms-drawer"]')!
    expect(drawer).not.toBeNull()
    expect(drawer.textContent).toContain('Blog')
    expect(drawer.textContent).toContain('Docs')
    expect(drawer.textContent).toContain('Catalog')
    expect(drawer.textContent).toContain('Swiss Grids on the Modern Web')

    // Switch to Bind to Page tab and bind Blog cards onto index.html
    await act(async () => {
      Array.from(drawer.querySelectorAll('button')).find(
        b => b.textContent?.trim() === 'Bind to Page',
      )!.click()
    })
    expect(drawer.textContent).toContain('data-cms-collection="blog"')

    await act(async () => {
      Array.from(drawer.querySelectorAll('button')).find(
        b => b.textContent?.trim() === 'Bind to index.html',
      )!.click()
    })

    // Switch to RSS & Sitemap tab and verify escaped XML output
    await act(async () => {
      Array.from(drawer.querySelectorAll('button')).find(
        b => b.textContent?.trim() === 'RSS & Sitemap',
      )!.click()
    })
    const xmlPreview = drawer.querySelector('[data-testid="cms-xml-preview"]')!
    expect(xmlPreview.textContent).toContain('<rss version="2.0"')
    expect(xmlPreview.textContent).toContain('Swiss Grids on the Modern Web')

    await act(async () => {
      Array.from(drawer.querySelectorAll('button')).find(
        b => b.textContent?.trim() === 'sitemap.xml',
      )!.click()
    })
    expect(xmlPreview.textContent).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')
  })

  it('opens Desktop/Mobile Auto-Fix Audit with 1280px/390px parity and resolves all 4 defects in 1 click', async () => {
    const site = createSiteFromTemplate('studio-agency')
    site.pages['index.html'] = site.pages['index.html']!.replace(
      '</main>',
      `
        <div style="width: 680px;">Oversized container</div>
        <p style="color: #bbbbbb; background-color: #ffffff;">Low contrast copy</p>
        <img src="assets/product-showcase.jpg" />
        <button type="button" style="width: 24px; height: 24px; padding: 2px;">Go</button>
      </main>`,
    )

    await act(async () => {
      root.render(<StatefulBoard initialSite={site} />)
    })

    const auditBtn = host.querySelector<HTMLButtonElement>('[data-testid="toolbar-audit-btn"]')!
    await act(async () => {
      auditBtn.click()
    })

    const drawer = host.querySelector('[data-testid="preflight-audit-drawer"]')!
    expect(drawer).not.toBeNull()
    // Side-by-side 1280px + 390px parity frames rendered
    expect(drawer.querySelector('[data-testid="page-frame-1280"]')).not.toBeNull()
    expect(drawer.querySelector('[data-testid="page-frame-390"]')).not.toBeNull()

    const list = drawer.querySelector('[data-testid="audit-autofix-list"]')!
    expect(list.textContent).toContain('overflows 390px mobile viewport')
    expect(list.textContent).toContain('contrast is')
    expect(list.textContent).toContain('missing alt attribute')
    expect(list.textContent).toContain('smaller than 44×44px')

    // Click 1-click "Fix All Safe Issues"
    const fixAllBtn = drawer.querySelector<HTMLButtonElement>('[data-testid="audit-fix-all-btn"]')!
    expect(fixAllBtn).not.toBeNull()
    await act(async () => {
      fixAllBtn.click()
    })

    // Immediately transitions to clean green state
    expect(drawer.querySelector('[data-testid="audit-autofix-clean"]')).not.toBeNull()
    expect(drawer.querySelector('[data-testid="audit-autofix-list"]')).toBeNull()
    expect(drawer.textContent).toContain('Desktop & Mobile Clean')
  })
})
