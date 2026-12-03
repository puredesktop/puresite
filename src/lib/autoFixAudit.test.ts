import { describe, expect, it } from 'vitest'
import {
  applyAllSafeAutoFixes,
  applyAutoFix,
  AUTOFIX_CSS_START,
  evaluateWcagContrast,
  findAccessibleForegroundHex,
  parseColorToRgb,
  runAutoFixAudit,
  wcagContrastRatio,
  wcagRelativeLuminance,
} from './autoFixAudit'
import { DESIGN_PRESETS, withDesignTokens } from './designTokens'
import type { LayoutRead } from './responsiveCheck'
import { createDefaultSiteDocument } from './siteDocument'

describe('Desktop (1280px) / Mobile (390px) Responsive & Accessibility Auto-Fix Audit', () => {
  it('computes exact WCAG 2.1 / 2.2 relative luminance and contrast ratios matching integrityCore.ts', () => {
    expect(parseColorToRgb('#fff')).toEqual({ r: 255, g: 255, b: 255 })
    expect(parseColorToRgb('#000000')).toEqual({ r: 0, g: 0, b: 0 })
    expect(parseColorToRgb('rgb(20, 23, 26)')).toEqual({ r: 20, g: 23, b: 26 })
    expect(parseColorToRgb('rgba(255, 255, 255, 1)')).toEqual({ r: 255, g: 255, b: 255 })
    expect(parseColorToRgb('rgba(0, 0, 0, 0.5)')).toBeNull()

    expect(wcagRelativeLuminance('#000000')).toBeCloseTo(0, 6)
    expect(wcagRelativeLuminance('#ffffff')).toBeCloseTo(1, 6)
    // Boundary check around sRGB 0.04045 threshold (c8 = 10 -> 10/255 = 0.039215 <= 0.04045)
    expect(wcagRelativeLuminance({ r: 10, g: 10, b: 10 })).toBeCloseTo(10 / 255 / 12.92, 6)

    expect(wcagContrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 2)
    expect(wcagContrastRatio('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5)

    const low = evaluateWcagContrast('#999999', '#ffffff')
    expect(low.passesAaNormal).toBe(false)
    expect(low.passesAaLarge).toBe(false)

    const largeOk = evaluateWcagContrast('#888888', '#ffffff')
    expect(largeOk.passesAaNormal).toBe(false)
    expect(largeOk.passesAaLarge).toBe(true)

    const fixedHex = findAccessibleForegroundHex('#aaaaaa', '#ffffff', 4.5)
    expect(wcagContrastRatio(fixedHex, '#ffffff')).toBeGreaterThanOrEqual(4.5)

    // Mid-gray boundary (#777777): white is only 4.478:1 (< 4.5), pure black is 4.689:1 (>= 4.5)
    const boundaryHex = findAccessibleForegroundHex('#999999', '#777777', 4.5)
    expect(wcagContrastRatio(boundaryHex, '#777777')).toBeGreaterThanOrEqual(4.5)
    expect(boundaryHex).toBe('#000000')
  })

  it('detects and 1-click auto-fixes horizontal overflow (inline widths, oversized images, tables, CSS)', () => {
    const doc = createDefaultSiteDocument()
    doc.pages['index.html'] = `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Overflow Test</title><link rel="stylesheet" href="styles/site.css" /></head>
  <body>
    <main>
      <div style="width: 720px; padding: 16px;">Wide card</div>
      <img src="assets/banner.jpg" alt="Wide banner" width="900" />
      <table><thead><tr><th>Metric</th><th>Value</th></tr></thead><tbody><tr><td>A</td><td>1</td></tr></tbody></table>
    </main>
  </body>
</html>`
    doc.styles += `\n@media (min-width: 900px) { .legacy-box { width: 640px; } }\n.legacy-box { width: 640px; border-width: 400px; max-width: 720px; }\n`

    const before = runAutoFixAudit({ document: doc, page: 'index.html' })
    const overflowIssues = before.issues.filter(i => i.category === 'horizontal-overflow')
    expect(overflowIssues.length).toBeGreaterThanOrEqual(4)
    expect(before.categories.find(c => c.category === 'horizontal-overflow')?.status).toBe('fail')

    const { document: fixed, fixedCount, report: after } = applyAllSafeAutoFixes(doc, 'index.html')
    expect(fixedCount).toBeGreaterThanOrEqual(4)
    expect(after.issues.filter(i => i.category === 'horizontal-overflow')).toHaveLength(0)
    expect(fixed.pages['index.html']).toContain('max-width: 100%')
    expect(fixed.pages['index.html']).toContain('class="ps-table-scroll"')
    expect(fixed.styles).toContain(AUTOFIX_CSS_START)
    // Desktop @media (min-width: 900px) rule stays untouched while base rule becomes fluid; border-width untouched
    expect(fixed.styles).toContain('@media (min-width: 900px) { .legacy-box { width: 640px; } }')
    expect(fixed.styles).toContain('width: min(640px, 100%)')
    expect(fixed.styles).toContain('border-width: 400px')
  })

  it('detects and 1-click auto-fixes WCAG color contrast failures (design tokens + inline styles)', () => {
    const doc = createDefaultSiteDocument()
    doc.styles = withDesignTokens(doc.styles, {
      ...DESIGN_PRESETS[0]!.tokens,
      ground: '#ffffff',
      ink: '#b5b5b5',
      inkSoft: '#c8c8c8',
    }) + `\n.dark-card { background: #111111; }\n`
    doc.pages['index.html'] = `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Contrast Test</title><link rel="stylesheet" href="styles/site.css" /></head>
  <body>
    <main>
      <p style="color: #9e9e9e; background-color: #ffffff;">Low contrast normal text</p>
      <div style="background-color: rgb(20, 23, 26); padding: 12px;">
        <p style="color: #ffffff;">Light text on dark ancestor card passes</p>
      </div>
      <div class="dark-card">
        <p style="color: #ffffff;">White text on CSS-classed dark card is never wrongly recolored</p>
      </div>
      <h2 style="color: #888888; background-color: #ffffff; font-size: 28px; font-weight: 700;">Passing large heading</h2>
      <h2 style="color: #cccccc; background-color: #ffffff; font-size: 28px; font-weight: 700;">Failing large heading</h2>
    </main>
  </body>
</html>`

    const before = runAutoFixAudit({ document: doc, page: 'index.html' })
    const contrastIssues = before.issues.filter(i => i.category === 'wcag-contrast')
    // 2 token issues (ink + inkSoft) + 2 failing inline styles (passing large heading at 3.54:1 is NOT flagged)
    expect(contrastIssues).toHaveLength(4)

    const { document: fixed, report: after } = applyAllSafeAutoFixes(doc, 'index.html')
    expect(after.issues.filter(i => i.category === 'wcag-contrast')).toHaveLength(0)
    expect(after.passed).toBe(true)
    expect(after.score).toBe(100)
    // Verify the patched inline colors truly pass WCAG AA
    expect(fixed.pages['index.html']).not.toContain('color: #9e9e9e')
    expect(fixed.pages['index.html']).not.toContain('color: #cccccc')
  })

  it('detects and 1-click auto-fixes missing, blank, and filename-only image alt text', () => {
    const doc = createDefaultSiteDocument()
    doc.pages['index.html'] = `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Alt Test</title><link rel="stylesheet" href="styles/site.css" /></head>
  <body>
    <main>
      <img src="assets/zurich-studio-interior.jpg" data-note="contains alt=fake inside value" />
      <img src="assets/team-portrait.png" alt="" />
      <img src="assets/chart.png" alt="IMG_0042.png" />
      <img src="assets/divider.svg" alt="" role="presentation" />
      <img src="assets/ok.png" alt="Product architecture diagram" />
    </main>
  </body>
</html>`

    const before = runAutoFixAudit({ document: doc, page: 'index.html' })
    const altIssues = before.issues.filter(i => i.category === 'missing-alt')
    expect(altIssues).toHaveLength(3)

    // Apply single 1-click fix on the first image
    const afterFirst = applyAutoFix(doc, altIssues[0]!)
    expect(afterFirst.pages['index.html']).toContain('alt="Zurich studio interior"')

    // Apply all remaining fixes
    const { document: fixed, report: after } = applyAllSafeAutoFixes(afterFirst, 'index.html')
    expect(after.issues.filter(i => i.category === 'missing-alt')).toHaveLength(0)
    expect(fixed.pages['index.html']).toContain('alt="Team portrait"')
    expect(fixed.pages['index.html']).toContain('alt="Chart"')
  })

  it('detects and 1-click auto-fixes tiny mobile tap targets (< 44x44px) including measured layout reads', () => {
    const doc = createDefaultSiteDocument()
    doc.pages['index.html'] = `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Tap Target Test</title><link rel="stylesheet" href="styles/site.css" /></head>
  <body>
    <main>
      <button type="button" style="width: 24px; height: 24px; padding: 2px;">×</button>
      <a href="/next.html" style="padding: 2px; font-size: 12px;">Next</a>
      <button type="button" style="min-width: 44px; min-height: 44px; padding: 10px 16px;">Accessible CTA</button>
    </main>
  </body>
</html>`

    const mobileRead: LayoutRead = {
      width: 390,
      scrollWidth: 420,
      boxes: [
        {
          label: 'button.tiny',
          text: '×',
          left: 16,
          right: 40,
          top: 16,
          bottom: 40,
          fontSize: 12,
          lines: 1,
          align: 'center',
          letterSpacingEm: 0,
          kind: 'button',
        },
      ],
    }

    const before = runAutoFixAudit({
      document: doc,
      page: 'index.html',
      layoutReads: { 'index.html@390': mobileRead },
    })
    const tapIssues = before.issues.filter(i => i.category === 'tiny-tap-target')
    expect(tapIssues.length).toBeGreaterThanOrEqual(3)

    const { document: fixed } = applyAllSafeAutoFixes(doc, 'index.html', {
      'index.html@390': mobileRead,
    })
    expect(fixed.pages['index.html']).toContain('min-width: 44px')
    expect(fixed.pages['index.html']).toContain('min-height: 44px')
    expect(fixed.styles).toContain('min-height: 44px')

    // Re-measuring with updated post-fix layout confirms clean pass (stale bad reads are never silently hidden)
    const staleStillFlagged = runAutoFixAudit({
      document: fixed,
      page: 'index.html',
      layoutReads: { 'index.html@390': mobileRead },
    })
    expect(staleStillFlagged.issues.some(i => i.id.startsWith('overflow:measured:'))).toBe(true)

    const freshMobileRead: LayoutRead = {
      width: 390,
      scrollWidth: 390,
      boxes: [
        {
          label: 'button.tiny',
          text: '×',
          left: 16,
          right: 60,
          top: 16,
          bottom: 60,
          fontSize: 12,
          lines: 1,
          align: 'center',
          letterSpacingEm: 0,
          kind: 'button',
        },
      ],
    }
    const afterFresh = runAutoFixAudit({
      document: fixed,
      page: 'index.html',
      layoutReads: { 'index.html@390': freshMobileRead },
    })
    expect(afterFresh.issues).toHaveLength(0)
    expect(afterFresh.score).toBe(100)
    expect(afterFresh.passed).toBe(true)
  })
})
