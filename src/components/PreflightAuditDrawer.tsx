/**
 * Unified Live Pre-Flight & Desktop/Mobile Auto-Fix Auditor Drawer for PureSite.
 *
 * Combines:
 *  1. Live Desktop (1280px) / Mobile (390px) Preview Parity (Side-by-Side or Single)
 *  2. 4-Category Responsive & Accessibility Auto-Fix Engine:
 *     - Horizontal Overflow (390px)
 *     - WCAG 2.2 AA Color Contrast (exact integrityCore relative luminance)
 *     - Missing Image `alt` Text
 *     - Tiny Tap Targets (< 44×44px on mobile)
 *     with 1-click per-issue Auto-Fix + 1-click "Fix All Safe Issues"
 *  3. SEO & Meta + Live Google Search & OpenGraph Social Card previews
 */
import { useEffect, useState } from 'react'
import { styled } from 'styled-components'
import type { AutoFixAuditReport, AutoFixIssue } from '../lib/autoFixAudit'
import type {
  AuditCategory,
  AuditFixAction,
  AuditSeverity,
  PreflightAuditReport,
} from '../lib/preflightAudit'
import { primaryLook, quiet } from '../ui/look'
import { PageFrame } from './PageFrame'

type ParityMode = 'side-by-side' | 'desktop' | 'mobile'
type DrawerFilter = 'all' | 'autofix' | AuditCategory

const CATEGORY_LABEL: Record<AuditCategory, string> = {
  seo: 'SEO & meta',
  accessibility: 'Accessibility',
  responsive: 'Responsive & build',
}

export function PreflightAuditDrawer({
  open,
  report,
  autoFixReport,
  pageHtml = '',
  styles = '',
  assets = {},
  checkingResponsive = false,
  onRunResponsiveCheck,
  onFix,
  onAutoFixIssue,
  onAutoFixAll,
  onClose,
}: {
  open: boolean
  report: PreflightAuditReport
  autoFixReport?: AutoFixAuditReport
  pageHtml?: string
  styles?: string
  assets?: Record<string, string>
  checkingResponsive?: boolean
  onRunResponsiveCheck?: () => void
  onFix: (action: AuditFixAction) => void
  onAutoFixIssue?: (issue: AutoFixIssue) => void
  onAutoFixAll?: () => void
  onClose: () => void
}): React.ReactElement | null {
  const [filter, setFilter] = useState<DrawerFilter>('all')
  const [parityMode, setParityMode] = useState<ParityMode>('side-by-side')

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose])

  if (!open) return null

  const autoFixIssues = autoFixReport?.issues ?? []
  const safeFixCount = autoFixIssues.filter(i => i.safeAutoFix).length

  // Blend Auto-Fix score into overall launch score display so fixing issues turns score green immediately.
  const combinedErrors =
    report.counts.errors + autoFixIssues.filter(i => i.severity === 'error').length
  const combinedWarnings =
    report.counts.warnings + autoFixIssues.filter(i => i.severity === 'warning').length
  const combinedScore = autoFixReport
    ? Math.max(0, Math.min(100, Math.round((report.score + autoFixReport.score) / 2)))
    : report.score
  const combinedGrade: PreflightAuditReport['grade'] =
    combinedErrors > 0
      ? 'Fix before launch'
      : combinedScore >= 90
        ? 'Ready'
        : 'Needs attention'

  const visibleItems =
    filter === 'autofix'
      ? []
      : report.items.filter(item => filter === 'all' || item.category === filter)

  const showAutoFixSection = filter === 'all' || filter === 'autofix'

  // What needs a decision comes first, worst first; passes are folded so they never bury a flag.
  const severityRank: Record<AuditSeverity, number> = { error: 0, warning: 1, pass: 2 }
  const flaggedItems = visibleItems
    .filter(item => item.severity !== 'pass')
    .sort((a, b) => severityRank[a.severity] - severityRank[b.severity])
  const passedItems = visibleItems.filter(item => item.severity === 'pass')
  const sortedAutoFixIssues = [...autoFixIssues].sort(
    (a, b) => severityRank[a.severity] - severityRank[b.severity],
  )
  const viewportLabel = (viewport: AutoFixIssue['viewport']): string =>
    viewport === 'mobile-390' ? '390px' : viewport === 'desktop-1280' ? '1280px' : '1280 + 390'

  return (
    <Scrim onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <Drawer
        role="dialog"
        aria-modal="true"
        aria-label="Pre-flight audit"
        data-testid="preflight-audit-drawer"
        data-site-overlay=""
      >
        <Header>
          <HeaderLeft>
            <Kicker>Desktop 1280 / Mobile 390 auto-fix audit</Kicker>
            <Title>Launch readiness &amp; live auto-fix</Title>
          </HeaderLeft>
          <HeaderActions>
            {onAutoFixAll && safeFixCount > 0 ? (
              <FixAllBtn
                type="button"
                data-testid="audit-fix-all-btn"
                onClick={onAutoFixAll}
              >
                Fix All Safe Issues ({safeFixCount})
              </FixAllBtn>
            ) : null}
            <Btn type="button" onClick={onClose}>Close</Btn>
          </HeaderActions>
        </Header>

        <ScoreStrip>
          <ScoreBox $grade={combinedGrade} data-testid="audit-score-box">
            <ScoreNum>{combinedScore}</ScoreNum>
            <ScoreMax>/ 100</ScoreMax>
          </ScoreBox>
          <ScoreMeta>
            <GradeRow>
              <GradeLabel>{combinedGrade}</GradeLabel>
              {autoFixReport ? (
                <ParityBadge $pass={autoFixReport.passed}>
                  {autoFixReport.passed
                    ? 'Desktop & Mobile Clean'
                    : `${autoFixReport.mobileIssues} mobile · ${autoFixReport.desktopIssues} desktop`}
                </ParityBadge>
              ) : null}
            </GradeRow>
            <CountLine>
              <CountItem $tone={combinedErrors > 0 ? 'error' : 'none'}>
                {combinedErrors} error{combinedErrors === 1 ? '' : 's'}
              </CountItem>
              <span aria-hidden>·</span>
              <CountItem $tone={combinedWarnings > 0 ? 'warning' : 'none'}>
                {combinedWarnings} warning{combinedWarnings === 1 ? '' : 's'}
              </CountItem>
              <span aria-hidden>·</span>
              <CountItem $tone="none">{report.counts.passes} passed</CountItem>
            </CountLine>
            <WeightLine>
              <PageName title={report.preview.page}>{report.preview.page}</PageName>
              {' · '}Payload {Math.max(1, Math.round(report.weight.totalBytes / 1024))} KB
              {' '}({Math.max(1, Math.round(report.weight.htmlBytes / 1024))} KB HTML,{' '}
              {Math.max(1, Math.round(report.weight.cssBytes / 1024))} KB CSS)
            </WeightLine>
          </ScoreMeta>
        </ScoreStrip>

        {autoFixReport ? (
          <PillarStrip aria-label="Auto-Fix category status">
            {autoFixReport.categories.map(cat => (
              <PillarChip key={cat.category} $pass={cat.status === 'pass'}>
                <PillarDot $pass={cat.status === 'pass'} />
                <span>{cat.label}</span>
                <PillarCount>
                  {cat.status === 'pass' ? 'PASS' : `${cat.issueCount}`}
                </PillarCount>
              </PillarChip>
            ))}
          </PillarStrip>
        ) : null}

        <Body>
          {pageHtml ? (
            <Section>
              <ParityHeader>
                <SectionTitle>LIVE DESKTOP (1280PX) / MOBILE (390PX) PARITY PREVIEW</SectionTitle>
                <ParityToggle role="group" aria-label="Preview parity mode">
                  {(
                    [
                      ['side-by-side', 'Side-by-Side'],
                      ['desktop', 'Desktop 1280px'],
                      ['mobile', 'Mobile 390px'],
                    ] as const
                  ).map(([id, label]) => (
                    <ParityBtn
                      key={id}
                      type="button"
                      aria-pressed={parityMode === id}
                      $active={parityMode === id}
                      onClick={() => setParityMode(id)}
                    >
                      {label}
                    </ParityBtn>
                  ))}
                </ParityToggle>
              </ParityHeader>

              <ParityStage $mode={parityMode} data-testid="audit-parity-stage">
                {parityMode !== 'mobile' ? (
                  <ViewportCard>
                    <ViewportCap>
                      <span>Desktop · 1280 × 720</span>
                      <ViewportStatus $ok={(autoFixReport?.desktopIssues ?? 0) === 0}>
                        {(autoFixReport?.desktopIssues ?? 0) === 0
                          ? 'Clean'
                          : `${autoFixReport?.desktopIssues} issue${autoFixReport?.desktopIssues === 1 ? '' : 's'}`}
                      </ViewportStatus>
                    </ViewportCap>
                    <FrameShell $w={parityMode === 'desktop' ? 512 : 352} $h={210}>
                      <PageFrame
                        html={pageHtml}
                        styles={styles}
                        assets={assets}
                        page={report.preview.page}
                        width={1280}
                        height={760}
                        scale={parityMode === 'desktop' ? 0.4 : 0.275}
                      />
                    </FrameShell>
                  </ViewportCard>
                ) : null}

                {parityMode !== 'desktop' ? (
                  <ViewportCard>
                    <ViewportCap>
                      <span>Mobile · 390 × 844</span>
                      <ViewportStatus $ok={(autoFixReport?.mobileIssues ?? 0) === 0}>
                        {(autoFixReport?.mobileIssues ?? 0) === 0
                          ? 'Clean'
                          : `${autoFixReport?.mobileIssues} issue${autoFixReport?.mobileIssues === 1 ? '' : 's'}`}
                      </ViewportStatus>
                    </ViewportCap>
                    <FrameShell $w={156} $h={210}>
                      <PageFrame
                        html={pageHtml}
                        styles={styles}
                        assets={assets}
                        page={report.preview.page}
                        width={390}
                        height={525}
                        scale={0.4}
                      />
                    </FrameShell>
                  </ViewportCard>
                ) : null}
              </ParityStage>
            </Section>
          ) : null}

          <FilterRow>
            <FilterTabs role="tablist" aria-label="Audit categories">
              {(
                [
                  ['all', 'All'],
                  ['autofix', `Auto-Fix (${autoFixIssues.length})`],
                  ['seo', 'SEO & Meta'],
                  ['accessibility', 'Accessibility'],
                  ['responsive', 'Responsive & Build'],
                ] as const
              ).map(([id, label]) => (
                <FilterTab
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={filter === id}
                  $active={filter === id}
                  onClick={() => setFilter(id)}
                >
                  {label}
                </FilterTab>
              ))}
            </FilterTabs>
            {onRunResponsiveCheck ? (
              <Btn
                type="button"
                disabled={checkingResponsive}
                onClick={onRunResponsiveCheck}
                title="Measure the active page at 390px (Phone) and 1280px (Desktop)"
              >
                {checkingResponsive ? 'Measuring…' : 'Measure 390 / 1280'}
              </Btn>
            ) : null}
          </FilterRow>

          {showAutoFixSection && autoFixReport ? (
            <Section>
              <ParityHeader>
                <SectionTitle>
                  AUTO-FIX RESPONSIVE &amp; ACCESSIBILITY CHECKS ({autoFixIssues.length} FLAG
                  {autoFixIssues.length === 1 ? '' : 'S'})
                </SectionTitle>
                {onAutoFixAll && safeFixCount > 0 ? (
                  <FixBtn type="button" onClick={onAutoFixAll}>
                    Fix All Safe Issues ({safeFixCount})
                  </FixBtn>
                ) : null}
              </ParityHeader>

              {autoFixIssues.length === 0 ? (
                <PassBanner data-testid="audit-autofix-clean">
                  All 4 Desktop/Mobile Auto-Fix checks pass: zero horizontal overflow at 390px,
                  WCAG 2.2 AA contrast verified, all images carry alt text, and touch targets meet
                  44×44px.
                </PassBanner>
              ) : (
                <CheckList data-testid="audit-autofix-list">
                  {sortedAutoFixIssues.map(issue => (
                    <CheckRow key={issue.id} $severity={issue.severity}>
                      <CheckMain>
                        <CheckHead>
                          <SevBadge $severity={issue.severity}>
                            {issue.severity === 'error' ? 'Error' : 'Warning'}
                          </SevBadge>
                          <ViewportTag>{viewportLabel(issue.viewport)}</ViewportTag>
                          {!issue.safeAutoFix ? <ReviewTag>Review first</ReviewTag> : null}
                        </CheckHead>
                        <CheckTitle>{issue.title}</CheckTitle>
                        <CheckDetail>
                          {issue.detail} <WcagRef>{issue.wcag}</WcagRef>
                        </CheckDetail>
                        {issue.snippet ? <Snippet title={issue.snippet}>{issue.snippet}</Snippet> : null}
                      </CheckMain>
                      {onAutoFixIssue ? (
                        <AutoFixActionBtn
                          type="button"
                          aria-label={`${issue.fixLabel}: ${issue.title}`}
                          onClick={() => onAutoFixIssue(issue)}
                        >
                          {issue.fixLabel}
                        </AutoFixActionBtn>
                      ) : null}
                    </CheckRow>
                  ))}
                </CheckList>
              )}
            </Section>
          ) : null}

          {filter !== 'autofix' ? (
            <>
              <PreviewGrid>
                <Section>
                  <SectionTitle>LIVE GOOGLE SEARCH PREVIEW</SectionTitle>
                  <GoogleCard>
                    <GoogleSite>{report.preview.siteName}</GoogleSite>
                    <GoogleUrl>{report.preview.url}</GoogleUrl>
                    <GoogleTitle>{report.preview.title}</GoogleTitle>
                    <GoogleDesc>{report.preview.description}</GoogleDesc>
                  </GoogleCard>
                </Section>

                <Section>
                  <SectionTitle>LIVE OPENGRAPH SOCIAL CARD</SectionTitle>
                  <OgCard>
                    {report.preview.ogImage ? (
                      <OgBanner>
                        <OgImageTag>og:image · {report.preview.ogImage}</OgImageTag>
                      </OgBanner>
                    ) : null}
                    <OgBody>
                      <OgHost>{report.preview.url.replace(/^https?:\/\//, '')}</OgHost>
                      <OgTitle>{report.preview.ogTitle}</OgTitle>
                      <OgDesc>{report.preview.ogDescription}</OgDesc>
                    </OgBody>
                  </OgCard>
                </Section>
              </PreviewGrid>

              {flaggedItems.length > 0 ? (
                <CheckList>
                  {flaggedItems.map(item => (
                    <CheckRow key={item.id} $severity={item.severity}>
                      <CheckMain>
                        <CheckHead>
                          <SevBadge $severity={item.severity}>
                            {item.severity === 'error' ? 'Error' : 'Warning'}
                          </SevBadge>
                          <CategoryTag>{CATEGORY_LABEL[item.category] ?? item.category}</CategoryTag>
                        </CheckHead>
                        <CheckTitle>{item.title}</CheckTitle>
                        <CheckDetail>{item.detail}</CheckDetail>
                      </CheckMain>
                      {item.fixAction ? (
                        <FixBtn
                          type="button"
                          aria-label={`${item.fixAction.label}: ${item.title}`}
                          onClick={() => onFix(item.fixAction!)}
                        >
                          {item.fixAction.label}
                        </FixBtn>
                      ) : null}
                    </CheckRow>
                  ))}
                </CheckList>
              ) : (
                <PassBanner>Nothing flagged in this view.</PassBanner>
              )}

              {passedItems.length > 0 ? (
                <PassFold>
                  <summary>
                    <FoldChevron aria-hidden viewBox="0 0 12 12">
                      <path d="M4.5 3 7.5 6 4.5 9" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    </FoldChevron>
                    {passedItems.length} passed check{passedItems.length === 1 ? '' : 's'}
                  </summary>
                  <PassList>
                    {passedItems.map(item => (
                      <PassRow key={item.id}>
                        <PassMark aria-hidden viewBox="0 0 12 12">
                          <path d="M2.5 6.2 5 8.5 9.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
                        </PassMark>
                        <span>
                          <PassTitle>{item.title}</PassTitle>
                          {item.detail ? <PassDetail> — {item.detail}</PassDetail> : null}
                        </span>
                      </PassRow>
                    ))}
                  </PassList>
                </PassFold>
              ) : null}
            </>
          ) : null}
        </Body>

        <Footer>
          <FootNote>
            1-click Auto-Fixes patch HTML &amp; styles cleanly with full Undo (⌘Z) support.
          </FootNote>
          <PrimaryBtn type="button" onClick={onClose}>Done</PrimaryBtn>
        </Footer>
      </Drawer>
    </Scrim>
  )
}

/* ── Look ─────────────────────────────────────────────────────────────────────
 * Chrome in the platform UI face; search/social previews mimic the reader's view.
 * Scale: 16/700 title · 13/500 body · 12/400 meta · 11/400 labels · 11/700 uppercase heads.
 * Highlights and badges are square (0px). Status colour sits on badges and marks only, never
 * on whole rows, so the list stays calm and the one rose action — Fix All — stands out.
 * Below 768px everything is one column, controls are 44px and nothing scrolls sideways.
 */

const NARROW = '(max-width: 768px)'
const TOUCH = '(pointer: coarse), (max-width: 768px)'
const UI_FONT = 'var(--platform-typography-font-family, system-ui, sans-serif)'
const MONO_FONT = 'var(--platform-typography-font-family-mono, ui-monospace, monospace)'

const touch = `
  @media ${TOUCH} { &&& { height: auto; min-height: 44px; padding: 0 14px; } }
`

const Scrim = styled.div`
  position: fixed;
  inset: 0;
  z-index: var(--platform-z-index-zi-app-modal, 50);
  display: flex;
  justify-content: flex-end;
  background: rgb(12 12 14 / 0.36);

  :root[data-platform-theme='dark'] & { background: rgb(0 0 0 / 0.55); }
  :root[data-platform-surface-palette='sepia']:not([data-platform-theme='dark']) &,
  :root[data-theme='sepia']:not([data-platform-theme='dark']) & { background: rgb(51 38 15 / 0.32); }
`

const Drawer = styled.section`
  width: min(860px, 100vw);
  max-width: 100vw;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-left: 1px solid var(--n-line);
  background: var(--n-sheet);
  color: var(--n-ink);
  font-family: ${UI_FONT};
  font-size: 13px;
  font-weight: 500;
  -webkit-font-smoothing: antialiased;

  @media ${NARROW} { border-left: 0; }
`

const Header = styled.div`
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--n-line);
  background: var(--n-sheet);

  @media ${NARROW} { padding: 10px 12px; }
`

const HeaderLeft = styled.div`
  min-width: 0;
  flex: 1 1 240px;
`

const HeaderActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-left: auto;
`

const Kicker = styled.div`
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--n-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`

const Title = styled.h2`
  margin: 2px 0 0;
  font-size: 16px;
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: -0.01em;
  color: var(--n-ink);
`

const ScoreStrip = styled.div`
  flex: none;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--n-fence);

  @media ${NARROW} { padding: 10px 12px; gap: 12px; }
`

const ScoreBox = styled.div<{ $grade: PreflightAuditReport['grade'] }>`
  flex: none;
  /* Fixed width: a score moving 9 → 100 never nudges the text beside it. */
  width: 84px;
  box-sizing: border-box;
  padding: 8px 6px;
  border: 1px solid
    ${({ $grade }) =>
      $grade === 'Fix before launch'
        ? 'var(--p-failed-text)'
        : $grade === 'Ready'
          ? 'var(--p-done-text)'
          : 'var(--b-amber)'};
  border-radius: 0;
  background: var(--n-panel);
  text-align: center;
  white-space: nowrap;
`

const ScoreNum = styled.span`
  font-size: 24px;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
`

const ScoreMax = styled.span`
  margin-left: 2px;
  font-size: 11px;
  font-weight: 400;
  color: var(--n-faint);
`

const ScoreMeta = styled.div`
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1;
`

const GradeRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
`

const GradeLabel = styled.div`
  font-size: 13px;
  font-weight: 700;
`

const ParityBadge = styled.span<{ $pass: boolean }>`
  padding: 1px 6px;
  border: 1px solid ${({ $pass }) => ($pass ? 'var(--p-done-text)' : 'var(--p-failed-text)')};
  border-radius: 0;
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: ${({ $pass }) => ($pass ? 'var(--p-done-text)' : 'var(--p-failed-text)')};
  background: var(--n-sheet);
  white-space: nowrap;
`

const CountLine = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 2px 6px;
  font-size: 12px;
  font-weight: 400;
  color: var(--n-faint);
  font-variant-numeric: tabular-nums;
`

const CountItem = styled.span<{ $tone: 'error' | 'warning' | 'none' }>`
  white-space: nowrap;
  color: ${({ $tone }) =>
    $tone === 'error' ? 'var(--p-failed-text)' : $tone === 'warning' ? 'var(--p-needs-you-text)' : 'var(--n-soft)'};
  font-weight: ${({ $tone }) => ($tone === 'none' ? 400 : 600)};
`

const WeightLine = styled.div`
  min-width: 0;
  font-size: 12px;
  font-weight: 400;
  color: var(--n-faint);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
`

const PageName = styled.span`
  display: inline-block;
  max-width: 22ch;
  vertical-align: bottom;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ${MONO_FONT};
  font-size: 11px;
  color: var(--n-soft);
`

const PillarStrip = styled.div`
  flex: none;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border-bottom: 1px solid var(--n-line);
  background: var(--n-panel);

  @media (max-width: 640px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
`

const PillarChip = styled.div<{ $pass: boolean }>`
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 8px 12px;
  border-right: 1px solid var(--n-fence);
  font-size: 12px;
  font-weight: 500;
  color: var(--n-ink);

  > span:nth-child(2) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  &:last-child { border-right: 0; }

  @media (max-width: 640px) {
    &:nth-child(2n) { border-right: 0; }
    &:nth-child(-n + 2) { border-bottom: 1px solid var(--n-fence); }
  }
`

const PillarDot = styled.span<{ $pass: boolean }>`
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 0;
  background: ${({ $pass }) => ($pass ? 'var(--p-done-text)' : 'var(--p-failed-text)')};
`

const PillarCount = styled.span`
  flex: none;
  min-width: 4ch;
  margin-left: auto;
  text-align: right;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.04em;
  font-variant-numeric: tabular-nums;
  color: var(--n-faint);
`

const Body = styled.div`
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  /* The gutter is always reserved, so switching filters never shifts the column. */
  scrollbar-gutter: stable;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 18px;

  @media ${NARROW} { padding: 12px; gap: 16px; }
`

const Section = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
`

const SectionTitle = styled.div`
  min-width: 0;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--n-faint);
  overflow-wrap: anywhere;
`

const ParityHeader = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
`

const ParityToggle = styled.div`
  display: inline-flex;
  max-width: 100%;
  border: 1px solid var(--n-line);
  border-radius: 0;
`

const ParityBtn = styled.button<{ $active: boolean }>`
  height: 28px;
  padding: 0 10px;
  border: 0;
  border-radius: 0;
  background: ${({ $active }) => ($active ? 'var(--p-chosen)' : 'var(--n-sheet)')};
  box-shadow: ${({ $active }) => ($active ? 'var(--p-chosen-edge)' : 'none')};
  color: var(--n-ink);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;

  & + & { border-left: 1px solid var(--n-line); }
  &:hover { background: ${({ $active }) => ($active ? 'var(--p-chosen)' : 'var(--n-hover)')}; }
  &:focus-visible { outline: 2px solid var(--p-text); outline-offset: -2px; }

  @media ${TOUCH} { height: 44px; padding: 0 10px; }
  @media (max-width: 420px) { padding: 0 8px; font-size: 11px; }
`

const ParityStage = styled.div<{ $mode: ParityMode }>`
  display: flex;
  flex-wrap: wrap;
  justify-content: ${({ $mode }) => ($mode === 'side-by-side' ? 'flex-start' : 'center')};
  gap: 12px;
  align-items: flex-start;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--n-line);
  background: var(--n-panel);
`

const ViewportCard = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
`

const ViewportCap = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  color: var(--n-soft);
  white-space: nowrap;
`

const ViewportStatus = styled.span<{ $ok: boolean }>`
  font-weight: 700;
  color: ${({ $ok }) => ($ok ? 'var(--p-done-text)' : 'var(--p-failed-text)')};
`

const FrameShell = styled.div<{ $w: number; $h: number }>`
  width: ${({ $w }) => $w}px;
  max-width: 100%;
  height: ${({ $h }) => $h}px;
  overflow: hidden;
  border: 1px solid var(--n-line);
  border-radius: 0;
  /* The site's own page: white unless the site says otherwise, in every theme. */
  background: #ffffff;
`

const PassBanner = styled.div`
  padding: 10px 12px;
  border: 1px solid var(--p-done-text);
  border-radius: 0;
  background: var(--n-panel);
  color: var(--n-ink);
  font-size: 12px;
  font-weight: 400;
  line-height: 1.45;
`

const PreviewGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;

  @media (max-width: 680px) {
    grid-template-columns: minmax(0, 1fr);
  }
`

const GoogleCard = styled.div`
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--n-line);
  border-radius: 0;
  background: var(--n-sheet);
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-family: Arial, ${UI_FONT};
`

const GoogleSite = styled.div`
  font-size: 12px;
  font-weight: 600;
  color: var(--n-ink);
  overflow-wrap: anywhere;
`

const GoogleUrl = styled.div`
  font-size: 12px;
  font-weight: 400;
  color: var(--n-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const GoogleTitle = styled.div`
  margin-top: 4px;
  font-size: 16px;
  font-weight: 400;
  line-height: 1.3;
  color: #1a0dab;
  overflow-wrap: anywhere;

  /* Search's own link colours, so the preview reads true in every theme. */
  :root[data-platform-theme='dark'] & { color: #99c3ff; }
`

const GoogleDesc = styled.div`
  font-size: 12px;
  font-weight: 400;
  line-height: 1.5;
  color: var(--n-soft);
  overflow-wrap: anywhere;
`

const OgCard = styled.div`
  min-width: 0;
  border: 1px solid var(--n-line);
  border-radius: 0;
  overflow: hidden;
  background: var(--n-panel);
`

const OgBanner = styled.div`
  padding: 14px 12px;
  border-bottom: 1px solid var(--n-fence);
  background: var(--n-selected);
`

const OgImageTag = styled.span`
  display: block;
  font-family: ${MONO_FONT};
  font-size: 11px;
  color: var(--n-soft);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const OgBody = styled.div`
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
`

const OgHost = styled.div`
  font-size: 11px;
  font-weight: 400;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--n-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const OgTitle = styled.div`
  font-size: 13px;
  font-weight: 700;
  color: var(--n-ink);
  overflow-wrap: anywhere;
`

const OgDesc = styled.div`
  font-size: 12px;
  font-weight: 400;
  line-height: 1.45;
  color: var(--n-soft);
  overflow-wrap: anywhere;
`

const FilterRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
`

const FilterTabs = styled.div`
  display: flex;
  flex-wrap: nowrap;
  gap: 0;
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
  scrollbar-width: none;
  border: 1px solid var(--n-line);

  &::-webkit-scrollbar { display: none; }

  @media ${NARROW} { flex: 1 1 100%; }
`

const FilterTab = styled.button<{ $active: boolean }>`
  flex: none;
  height: 30px;
  padding: 0 12px;
  border: 0;
  border-radius: 0;
  background: ${({ $active }) => ($active ? 'var(--p-chosen)' : 'var(--n-sheet)')};
  box-shadow: ${({ $active }) => ($active ? 'var(--p-chosen-edge)' : 'none')};
  color: ${({ $active }) => ($active ? 'var(--n-ink)' : 'var(--n-soft)')};
  font: inherit;
  font-size: 12px;
  /* One weight for every state, so choosing a filter never reflows the strip. */
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  cursor: pointer;

  & + & { border-left: 1px solid var(--n-line); }
  &:hover { color: var(--n-ink); background: ${({ $active }) => ($active ? 'var(--p-chosen)' : 'var(--n-hover)')}; }
  &:focus-visible { outline: 2px solid var(--p-text); outline-offset: -2px; }

  @media ${TOUCH} { height: 44px; }
`

const CheckList = styled.div`
  display: flex;
  flex-direction: column;
  border: 1px solid var(--n-line);
  border-bottom: 0;
`

const CheckRow = styled.div<{ $severity: AuditSeverity }>`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 12px;
  min-width: 0;
  padding: 10px 12px;
  border-bottom: 1px solid var(--n-line);
  border-radius: 0;
  background: var(--n-sheet);
`

const CheckMain = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1 1 260px;
`

const CheckHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
`

const tag = `
  flex: none;
  padding: 1px 6px;
  border-radius: 0;
  font-size: 11px;
  line-height: 1.45;
  white-space: nowrap;
`

const SevBadge = styled.span<{ $severity: AuditSeverity }>`
  ${tag}
  font-weight: 700;
  background: ${({ $severity }) =>
    $severity === 'error'
      ? 'var(--p-failed-text)'
      : $severity === 'warning'
        ? 'var(--b-amber)'
        : 'var(--p-done-text)'};
  color: ${({ $severity }) =>
    $severity === 'error'
      ? 'var(--p-failed-on-text)'
      : $severity === 'warning'
        ? 'var(--b-on-amber)'
        : 'var(--p-done-on-text)'};
`

const ViewportTag = styled.span`
  ${tag}
  border: 1px solid var(--n-line);
  background: var(--n-panel);
  color: var(--n-soft);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
`

const CategoryTag = styled(ViewportTag)``

const ReviewTag = styled.span`
  ${tag}
  border: 1px solid var(--p-needs-you-text);
  color: var(--p-needs-you-text);
  font-weight: 600;
`

const CheckTitle = styled.span`
  font-size: 13px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--n-ink);
  overflow-wrap: anywhere;
`

const CheckDetail = styled.span`
  font-size: 12px;
  font-weight: 400;
  line-height: 1.45;
  color: var(--n-soft);
  overflow-wrap: anywhere;
`

const WcagRef = styled.span`
  white-space: nowrap;
  font-size: 11px;
  font-weight: 600;
  color: var(--n-faint);
`

const Snippet = styled.code`
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 3px 6px;
  border: 1px solid var(--n-fence);
  background: var(--n-panel);
  font-family: ${MONO_FONT};
  font-size: 11px;
  color: var(--n-soft);
`

const FixBtn = styled.button`
  ${quiet}
  flex: none;
  max-width: 100%;
  font-family: inherit;
  font-size: 12px;
  ${touch}
`

const AutoFixActionBtn = styled(FixBtn)`
  color: var(--p-deep);
  border-color: var(--p-text);
`

const FixAllBtn = styled.button`
  ${quiet}
  ${primaryLook}
  font-family: inherit;
  font-variant-numeric: tabular-nums;
  ${touch}
`

const PassFold = styled.details`
  border: 1px solid var(--n-fence);
  background: var(--n-sheet);

  > summary {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    padding: 0 12px;
    list-style: none;
    cursor: pointer;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--n-soft);
  }
  > summary::-webkit-details-marker { display: none; }
  > summary:hover { background: var(--n-hover); color: var(--n-ink); }
  > summary:focus-visible { outline: 2px solid var(--p-text); outline-offset: -2px; }
  &[open] > summary svg { transform: rotate(90deg); }

  @media ${TOUCH} { > summary { min-height: 44px; } }
`

const FoldChevron = styled.svg`
  flex: none;
  width: 12px;
  height: 12px;
  color: var(--n-faint);
  transition: transform 0.12s ease;
`

const PassList = styled.div`
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--n-fence);
`

const PassRow = styled.div`
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  padding: 6px 12px;
  border-bottom: 1px solid var(--n-fence);
  font-size: 12px;
  font-weight: 400;
  line-height: 1.45;

  &:last-child { border-bottom: 0; }
  > span { min-width: 0; overflow-wrap: anywhere; }
`

const PassMark = styled.svg`
  flex: none;
  width: 12px;
  height: 12px;
  align-self: center;
  color: var(--p-done-text);
`

const PassTitle = styled.span`
  font-weight: 500;
  color: var(--n-ink);
`

const PassDetail = styled.span`
  color: var(--n-faint);
`

const Footer = styled.div`
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 10px 16px;
  border-top: 1px solid var(--n-line);
  background: var(--n-sheet);

  @media ${NARROW} { padding: 10px 12px calc(10px + env(safe-area-inset-bottom, 0px)); }
`

const FootNote = styled.span`
  min-width: 0;
  flex: 1 1 220px;
  font-size: 12px;
  font-weight: 400;
  color: var(--n-faint);
`

const Btn = styled.button`
  ${quiet}
  font-family: inherit;
  ${touch}
`

const PrimaryBtn = styled.button`
  ${quiet}
  ${primaryLook}
  font-family: inherit;
  ${touch}
`

