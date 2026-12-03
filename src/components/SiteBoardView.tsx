/**
 * The board IS the app.
 *
 * Pages down the left in nav order, the page itself in the middle at a real
 * viewport width, and everything you can change to it on the right. Tabs for
 * Pages and Files sit at the left of the stage head rather than in the
 * shell's toolbar, because they are two views of this one workspace and not
 * two places to be; what they switch is still the left strip.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { styled } from 'styled-components'
import { agentsOffered } from '@purescience/platform-ui/bridge/workspace'
import { outputOffered } from '../lib/offered'
import {previewViewport,type PreviewViewport} from '../lib/previewViewport'
import { PageFrame } from './PageFrame'
import { SiteMapOverlay } from './SiteMapOverlay'
import { PromiseSheet } from './PromiseSheet'
import { WorkList } from './WorkList'
import { ChangesSheet } from './ChangesSheet'
import { SelectionAsk } from './SelectionAsk'
import { CommandPalette } from './CommandPalette'
import { QuestionsSheet } from './QuestionsSheet'
import { CompactPageBar } from './CompactPageBar'
import { SectionPickerModal } from './SectionPickerModal'
import { ElementQuickControls } from './ElementQuickControls'
import { DesignStudioDrawer } from './DesignStudioDrawer'
import { PreflightAuditDrawer } from './PreflightAuditDrawer'
import { CollectionsCmsDrawer } from './CollectionsCmsDrawer'
import { CloudShareDrawer } from './CloudShareDrawer'
import {
  bindMetricAttr,
  bindTableAttr,
  LiveDataPanel,
  refreshHtmlLiveBindings,
  transformToSiteSectionHtml,
  WorkspaceThreadStrip,
  type LiveDataset,
  type TransformEnvelope,
} from '@purescience/platform-ui/suite'
import {
  applyAllSafeAutoFixes,
  applyAutoFix,
  runAutoFixAudit,
  type AutoFixIssue,
} from '../lib/autoFixAudit'
import {
  bindCollectionToPage,
  createStarterCmsCollections,
  type CmsCollection,
  type CmsLayoutMode,
} from '../lib/cmsCollections'
import { runPreflightAudit, type AuditFixAction } from '../lib/preflightAudit'
import type { DesignTokens } from '../lib/designTokens'
import type { LayoutRead } from '../lib/responsiveCheck'
import {
  linkGraph,
  linksForPage,
  promiseBrief,
  promiseFor,
  type PromisedPage,
} from '../lib/siteLinks'
import { ASSET_ROLES, notesFrom, type MaterialItem } from '../lib/material'
import { nameOf, suggestedName, usedOn } from '../lib/assetNames'
import { draftState, draftSummary, liveUrlFor, stateOf } from '../lib/draftState'
import { fetchLivePage } from '../bridge/platformBridge'
import {
  isSafeUrlScheme,
  readPageHead,
  type ElementAlign,
  type ElementSpacing,
  type PageHeadMeta,
} from '../lib/pages'
import { isSafeHttpUrl } from '../lib/publishServices'
import { requiredAssetNames } from '../lib/buildSite'
import { primaryLook, quiet } from '../ui/look'
import { APP_ACCENT, VIEWPORTS, type ViewportId } from '../constants'
import { escapeHtml, urlPathFor, type SiteDocument, type SitePage } from '../lib/siteDocument'
import { siteHash } from '../lib/siteHash'
import type { AssetRole } from '../lib/assetNotes'
import type { CheckFinding } from '../lib/buildSite'
import { siteNeedsData, type Collection, type DataProvider } from '../lib/siteData'
import type { SiteSelection } from '../agents/catalog'
import { verificationBadge, type SiteVerification } from '../lib/siteVerification'
import { revisionLabel, type RevisionEntry } from '@purescience/platform-ui/editing/revisionHistory'
import { assetRefs, collectionRefs, elementRefs, pageRefs, revisionRefs, withOpenSurface } from '../agentRefs'


function appendSnippetToPageHtml(curHtml: string, snippet: string): string {
  if (/<\/main>/i.test(curHtml)) {
    return curHtml.replace(/<\/main>/i, match => `${snippet}${match}`)
  }
  if (/<\/body>/i.test(curHtml)) {
    return curHtml.replace(/<\/body>/i, match => `${snippet}${match}`)
  }
  return `${curHtml}\n${snippet}`
}

export function SiteBoardView({
  document,
  pages,
  material,
  publicationAssets,
  previews,
  collections,
  dataProvider,
  onAddFormForCollection,
  onDeleteCollection,
  selectedPage,
  pageSelection,
  onPageSelection,
  selection,
  findings,
  verification,
  onRecheck,
  revisions,
  onRestoreRevision,
  statusAction,
  status,
  asking,
  viewport,
  onViewport,
  onPreviewViewport,
  onSelectPage,
  onSelectElement,
  onEditElement,
  onAddPage,
  onBuildPromise,
  onRepointPromise,
  onUnlinkPromise,
  onBuildAllPromises,
  onLinkSelection,
  onSetGoal,
  onDeletePage,
  onDuplicatePage,
  onRenamePage,
  onAdd404Page,
  onUpdatePageHead,
  onWritePageSource,
  onWriteStylesSource,
  onDeleteAsset,
  onCleanUnusedAssets,
  onMovePage,
  onSetPageTitle,
  onSetElementText,
  onSetElementSrc,
  onInsertSection,
  onApplyDesignTokens,
  onSaveCmsCollections,
  onBindCmsCollection,
  onGenerateCmsDetailPages,
  onApplyAutoFixIssue,
  onApplyAllAutoFixes,
  onMoveElement,
  onDuplicateElement,
  onDeleteElement,
  onSetElementLink,
  onSetElementAlt,
  onSetElementLayout,
  onCheckResponsive,
  onOpenExternalUrl,
  onStatusMessage,
  cloudShareOpen,
  onCloudShareOpenChange,
  onAddFiles,
  onSetRole,
  onDescribe,
  onRenameFile,
  onUseFileInstead,
  onDescribeAll,
  describing,
  onAsk,
  onOpenHtml,
  onOpenInBrowser,
  onPublish,
  onExport,
  exporting,
  brandChip,
  onOpenBrand,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  modalOpen = false,
  compact = false,
}: {
  document: SiteDocument
  pages: SitePage[]
  publicationAssets?: Record<string, string>
  material: MaterialItem[]
  previews: Record<string, string>
  collections: Collection[]
  /** The chosen host's storage, when it has any. */
  dataProvider: DataProvider | undefined
  onAddFormForCollection: (collection: string) => void
  onDeleteCollection: (name: string) => void
  selectedPage: string
  /** Pages a request applies to. Empty means just the one on screen. */
  pageSelection: string[]
  onPageSelection: (pages: string[]) => void
  selection: SiteSelection | null
  findings: CheckFinding[]
  /** Whether the preview is the site that ships, and why not yet. */
  verification: SiteVerification
  /** Measure again now — the badge's own affordance while it says "being checked". */
  onRecheck: () => void
  /** Snapshots, newest first: each is the whole site before a change. */
  revisions: RevisionEntry[]
  onRestoreRevision: (file: string) => void
  /** One action beside the status line — Undo, after an ask or agent write. */
  statusAction: { label: string; title?: string; onClick: () => void } | null
  status: string
  asking: boolean
  viewport: ViewportId
  onViewport: (id: ViewportId) => void
  onPreviewViewport: (size:PreviewViewport) => void
  onSelectPage: (page: string) => void
  onSelectElement: (selection: SiteSelection | null) => void
  /** Typing in the page itself: the edited element arrives serialized. */
  onEditElement: (page: string, path: string, outerHtml: string) => boolean | void
  onAddPage: () => void
  /** Build a page some link promised, from the sentences that promised it. */
  onBuildPromise: (path: string, title: string, brief: string) => void
  /** Send every link that promised a page at one that exists instead. */
  onRepointPromise: (from: string, to: string) => void
  /** Keep the words, drop the link, wherever the page was promised. */
  onUnlinkPromise: (path: string) => void
  /** Make every promised page at once, as drafts, in one request. */
  onBuildAllPromises: (promises: Array<{ path: string; title: string; brief: string }>) => void
  /** Wrap what is selected in a link, which may promise a page. */
  onLinkSelection: (page: string, path: string, href: string) => void
  /** Name the page the site is for; nothing is guessed on the person's behalf. */
  onSetGoal: (page: string | null) => void
  onDeletePage: (page: string) => void
  onDuplicatePage?: (page: string) => void
  onRenamePage?: (oldPath: string, newPath: string) => void
  onAdd404Page?: () => void
  onUpdatePageHead?: (page: string, patch: Partial<PageHeadMeta>) => void
  onWritePageSource?: (page: string, html: string) => void
  onWriteStylesSource?: (css: string) => void
  onDeleteAsset?: (name: string) => void
  onCleanUnusedAssets?: (names: string[]) => void
  onMovePage: (from: number, to: number) => void
  onSetPageTitle: (page: string, title: string) => void
  onSetElementText: (page: string, path: string, text: string) => void
  onSetElementSrc: (page: string, path: string, src: string) => void
  onInsertSection?: (page: string, sectionId: string) => void
  onApplyDesignTokens?: (tokens: DesignTokens) => void
  onSaveCmsCollections?: (collections: CmsCollection[], notice?: string) => void
  onBindCmsCollection?: (
    collection: CmsCollection,
    options: { page: string; layout: CmsLayoutMode; itemSlug?: string; linkToDetailPages: boolean },
  ) => void
  onGenerateCmsDetailPages?: (collection: CmsCollection, options?: { overwrite?: boolean }) => void
  onApplyAutoFixIssue?: (issue: AutoFixIssue) => void
  onApplyAllAutoFixes?: (page: string, layoutReads?: Record<string, LayoutRead | null>) => void
  onMoveElement?: (page: string, path: string, direction: 'up' | 'down') => void
  onDuplicateElement?: (page: string, path: string) => void
  onDeleteElement?: (page: string, path: string) => void
  onSetElementLink?: (page: string, path: string, input: { href: string; newTab?: boolean }) => void
  onSetElementAlt?: (page: string, path: string, alt: string) => void
  onSetElementLayout?: (page: string, path: string, patch: { align?: ElementAlign; spacing?: ElementSpacing }) => void
  onCheckResponsive?: (page: string) => Promise<Record<string, LayoutRead | null>>
  onOpenExternalUrl?: (url: string) => void
  onStatusMessage?: (message: string) => void
  cloudShareOpen?: boolean
  onCloudShareOpenChange?: (open: boolean) => void
  onAddFiles: () => void
  onSetRole: (name: string, role: AssetRole) => void
  /** A description typed by hand — what the file shows, for drafting. */
  onDescribe: (name: string, description: string) => void
  /** Set the short name a file answers to; the markup keeps the real path. */
  onRenameFile: (file: string, called: string) => void
  /** Point every reference to a missing file at one that is here. */
  onUseFileInstead: (missing: string, file: string) => void
  /** Ask the model to look at every undescribed image. */
  onDescribeAll: () => void
  describing: boolean
  onAsk: (request: string) => void
  onOpenHtml: () => void
  onOpenInBrowser: () => void
  onExport: (format: 'pdf' | 'png') => void
  exporting: boolean
  onPublish: () => void
  /** The brand the site is in, as the toolbar says it; null hides the chip. */
  brandChip: { label: string; title: string } | null
  /** The brand sheet: which brand, and "Propose to organisation…". */
  onOpenBrand: () => void
  canUndo?: boolean
  canRedo?: boolean
  onUndo?: () => void
  onRedo?: () => void
  /** True when an external modal (PublishDialog, BrandSheet, NewSiteWizard, etc.) is open. */
  modalOpen?: boolean
  /** In or beside the Executive room: the page, its words and its neighbours. Everything else stays mounted, hidden. */
  compact?: boolean
}): React.ReactElement {
  // The site map used to be a column of cards here. The links in the content
  // are the map now, so this strip opens only for what is not a page: the
  // files, and the records a form writes.
  const [tab, setTab] = useState<'none' | 'pages' | 'files' | 'data'>('none')
  const [picking, setPicking] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)
  const [workOpen, setWorkOpen] = useState(false)
  const [changesOpen, setChangesOpen] = useState(false)
  const [findOpen, setFindOpen] = useState(false)
  const [questionsOpen, setQuestionsOpen] = useState(false)
  const [sectionPickerOpen, setSectionPickerOpen] = useState(false)
  const [designOpen, setDesignOpen] = useState(false)
  const [collectionsOpen, setCollectionsOpen] = useState(false)
  const [localCmsCollections, setLocalCmsCollections] = useState<CmsCollection[]>(() =>
    createStarterCmsCollections(),
  )
  const [auditOpen, setAuditOpen] = useState(false)
  const [liveDataOpen, setLiveDataOpen] = useState(false)
  const [liveRefreshSummary, setLiveRefreshSummary] = useState<string | null>(null)
  const [internalCloudOpen, setInternalCloudOpen] = useState(false)
  const [layoutReadState, setLayoutReadState] = useState<{
    page: string
    docHash: string
    reads: Record<string, LayoutRead | null>
  } | null>(null)
  const [checkingResponsive, setCheckingResponsive] = useState(false)
  const responsiveCheckGenRef = useRef(0)
  const currentDocHash = useMemo(() => siteHash(document), [document])
  const layoutReads = useMemo<Record<string, LayoutRead | null>>(
    () =>
      layoutReadState &&
      layoutReadState.page === selectedPage &&
      layoutReadState.docHash === currentDocHash
        ? layoutReadState.reads
        : {},
    [layoutReadState, selectedPage, currentDocHash],
  )
  const cloudOpen = cloudShareOpen ?? internalCloudOpen
  const setCloudOpen = useCallback(
    (next: boolean) => {
      setInternalCloudOpen(next)
      onCloudShareOpenChange?.(next)
    },
    [onCloudShareOpenChange],
  )
  /** Which of the two sites is on the stage. */
  const [side, setSide] = useState<'draft' | 'live' | 'both'>('draft')
  const [livePage, setLivePage] = useState<{
    page: string
    status: 'loading' | 'loaded' | 'error'
    html: string | null
  } | null>(null)
  /** Simulated color scheme for the preview frame. */
  const [colorScheme, setColorScheme] = useState<'light' | 'dark'>('light')
  /** In-app HTML & CSS source drawer. */
  const [sourceOpen, setSourceOpen] = useState(false)
  const [sourceTab, setSourceTab] = useState<'html' | 'css'>('html')
  const [sourceDraft, setSourceDraft] = useState('')
  const [sourceDirty, setSourceDirty] = useState(false)
  const [copiedHtml, setCopiedHtml] = useState(false)
  /** Collapsible Page head / SEO editor & slug rename in the right rail. */
  const [seoOpen, setSeoOpen] = useState(false)
  const [renamingSlug, setRenamingSlug] = useState(false)
  const [slugDraft, setSlugDraft] = useState('')
  /** Inline confirmations (never window.confirm). */
  const [confirmDeletePage, setConfirmDeletePage] = useState(false)
  const [confirmDeleteCollection, setConfirmDeleteCollection] = useState<string | null>(null)
  const [confirmDeleteAsset, setConfirmDeleteAsset] = useState<string | null>(null)
  const [confirmCleanUnused, setConfirmCleanUnused] = useState(false)
  const [copiedAssetRef, setCopiedAssetRef] = useState<string | null>(null)
  const copiedAssetTimerRef = useRef<number | null>(null)
  const copiedHtmlTimerRef = useRef<number | null>(null)
  useEffect(() => {
    return () => {
      if (copiedAssetTimerRef.current !== null) window.clearTimeout(copiedAssetTimerRef.current)
      if (copiedHtmlTimerRef.current !== null) window.clearTimeout(copiedHtmlTimerRef.current)
    }
  }, [])
  /** A page a link promises, opened from the content or from the map. */
  const [promise, setPromise] = useState<PromisedPage | null>(null)
  const agents = agentsOffered()
  const output = outputOffered()
  const [request, setRequest] = useState('')
  const [filesOpen, setFilesOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const historyNow = Date.now()

  // Off, both of these add nothing to the DOM. Compact's look is in compact-in-room.css.
  const hidden = compact ? { 'data-compact-hide': '' } : undefined
  const part = (name: string) => (compact ? { 'data-compact-part': name } : undefined)
  // The box is the reader's screen here: the person's preview size is kept for the full app, not lost.
  const shownViewport: ViewportId = compact ? 'desktop' : viewport
  const stageInset = compact ? 0 : STAGE_INSET

  const commitFrame = useRef<((then: () => void) => void) | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const [stageSize,setStageSize]=useState({width:0,height:0})
  const frame=previewViewport(shownViewport,stageSize)
  const zoom=frame.scale

  useLayoutEffect(()=>{
    const node=stageRef.current
    if(!node)return
    const measure=()=>{
      // The design fits inside the stage's grey inset, not under it.
      const box=node.getBoundingClientRect()
      const width=box.width-2*stageInset
      const height=box.height-2*stageInset
      if(width<=0||height<=0)return
      setStageSize(current=>current.width===width&&current.height===height?current:{width,height})
    }
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(node)
    // Keep the window fallback for embedded hosts that miss observer callbacks.
    window.addEventListener('resize',measure)
    return ()=>{observer.disconnect();window.removeEventListener('resize',measure)}
  },[viewport,tab,pages.length,stageInset])
  useLayoutEffect(()=>{
    onPreviewViewport({id:shownViewport,width:frame.width,height:frame.height})
  },[shownViewport,frame.width,frame.height,onPreviewViewport])

  const html = document.pages[selectedPage] ?? ''
  const selectedTitle = pages.find(page => page.path === selectedPage)?.title ?? selectedPage
  const [titleDraft, setTitleDraft] = useState(selectedTitle)
  useEffect(() => {
    setTitleDraft(selectedTitle)
  }, [selectedPage, selectedTitle])
  useEffect(() => {
    setConfirmDeletePage(false)
    setRenamingSlug(false)
    setSlugDraft(selectedPage)
  }, [selectedPage])
  // Sync source drawer draft carefully so unsaved CSS edits survive page switches
  // and unsaved edits in either tab are not clobbered by unrelated document updates.
  const prevSourcePageRef = useRef(selectedPage)
  useEffect(() => {
    const pageChanged = prevSourcePageRef.current !== selectedPage
    prevSourcePageRef.current = selectedPage
    if (!sourceOpen) return
    if (sourceTab === 'html') {
      if (pageChanged || !sourceDirty) {
        setSourceDraft(html)
        setSourceDirty(false)
      }
    } else if (!sourceDirty) {
      setSourceDraft(document.styles)
    }
  }, [sourceOpen, sourceTab, selectedPage, html, document.styles, sourceDirty])

  const openSourceDrawer = useCallback(
    (nextOpen: boolean) => {
      setSourceOpen(nextOpen)
      if (nextOpen) {
        setSourceDraft(sourceTab === 'html' ? html : document.styles)
        setSourceDirty(false)
      }
    },
    [sourceTab, html, document.styles],
  )

  const switchSourceTab = useCallback(
    (nextTab: 'html' | 'css') => {
      setSourceTab(nextTab)
      setSourceDraft(nextTab === 'html' ? html : document.styles)
      setSourceDirty(false)
    },
    [html, document.styles],
  )

  const commitTitle = useCallback(() => {
    if (titleDraft !== selectedTitle) onSetPageTitle(selectedPage, titleDraft)
  }, [titleDraft, selectedTitle, onSetPageTitle, selectedPage])

  const selectedRefs = pageRefs(
    selectedPage,
    selectedTitle,
    document.manifest.pages.indexOf(selectedPage),
  )
  const picked = selection?.page === selectedPage ? selection : null
  const pageFindings = findings.filter(finding => finding.page === selectedPage)
  // What the writing says the site is. The board, the map and the agent tools
  // all read this, so they cannot disagree about what exists.
  const graph = useMemo(() => linkGraph(document), [document])
  const pageLinkage = useMemo(() => linksForPage(graph, selectedPage), [graph, selectedPage])
  const openPromise = (path: string): void => {
    const found = promiseFor(graph, path)
    if (found) setPromise(found)
  }
  /** Where a file is used, said plainly, for the files list. */
  const fileUse = (file: string): string => {
    const pages_ = usedOn(document.pages, file, document.styles)
    return pages_.length ? `on ${pages_.length} place${pages_.length === 1 ? '' : 's'}` : 'not used yet'
  }
  const unusedAssetNames = useMemo(() => {
    const used = new Set(
      requiredAssetNames({
        ...document,
        manifest: { ...document.manifest, assets: notesFrom(material) },
      }),
    )
    return material
      .filter(item => item.role !== 'reference' && !used.has(item.name) && !item.name.startsWith('fonts/'))
      .map(item => item.name)
  }, [document, material])
  // What readers have, against what is here. Offline: the fingerprints of
  // the last publish are enough to say what has moved.
  const draft = useMemo(
    () => draftState(document, document.manifest.published, publicationAssets),
    [document, publicationAssets],
  )
  const liveUrl = liveUrlFor(document.manifest.published, selectedPage)

  // Switching to an unpublished site resets comparison mode back to Draft.
  useEffect(() => {
    if (!document.manifest.published?.url) setSide('draft')
  }, [document.manifest.published?.url])

  // The live page is fetched only when it is asked for, and again whenever
  // the page on screen changes, so what is beside the draft is this page.
  useEffect(() => {
    if (side === 'draft') return
    if (!liveUrl || !isSafeHttpUrl(liveUrl)) {
      setLivePage({ page: selectedPage, status: 'error', html: null })
      return
    }
    let cancelled = false
    setLivePage({ page: selectedPage, status: 'loading', html: null })
    void fetchLivePage(liveUrl).then(fetched => {
      if (!cancelled) {
        setLivePage({
          page: selectedPage,
          status: fetched !== null ? 'loaded' : 'error',
          html: fetched,
        })
      }
    })
    return () => {
      cancelled = true
    }
  }, [side, liveUrl, selectedPage])

  const errors = findings.filter(finding => finding.severity === 'error')
  // What keeps THIS page from verified, beyond the findings already listed.
  const pageNotes = (verification.pages[selectedPage]?.reasons ?? []).filter(
    reason => !pageFindings.some(finding => finding.message === reason),
  )

  const highlight = useMemo(() => (picked && !compact ? [picked.path] : []), [picked, compact])

  /** Compact never shows a blank sheet without saying so. */
  const pageIsBlank = useMemo(() => {
    if (!compact) return false
    const body = new DOMParser().parseFromString(html, 'text/html').body
    return !(body.textContent ?? '').trim() && !body.querySelector('img, picture, video, svg, iframe, canvas')
  }, [compact, html])

  /**
   * Data is a tab only when the site is trying to collect something.
   *
   * "The host could store records" is true of every here.now site, so it
   * would put a tab on every site that is only pages — noise on the thing
   * most people are building. A form on a page, or a collection that
   * already exists, means somewhere to put records is a live question.
   */
  const hasForm = useMemo(
    () => Object.values(document.pages).some(html => /<form[\s>]/i.test(html)),
    [document.pages],
  )
  const showData = siteNeedsData({ pages: document.pages, collections })

  const cmsCollections = useMemo(
    () =>
      document.manifest.cmsCollections && document.manifest.cmsCollections.length > 0
        ? document.manifest.cmsCollections
        : localCmsCollections,
    [document.manifest.cmsCollections, localCmsCollections],
  )

  const handleSaveCmsCollections = useCallback(
    (next: CmsCollection[], notice?: string) => {
      setLocalCmsCollections(next)
      onSaveCmsCollections?.(next, notice)
    },
    [onSaveCmsCollections],
  )

  const handleBindCmsCollection = useCallback(
    (
      collection: CmsCollection,
      options: { page: string; layout: CmsLayoutMode; itemSlug?: string; linkToDetailPages: boolean },
    ) => {
      if (onBindCmsCollection) {
        onBindCmsCollection(collection, options)
        return
      }
      const nextDoc = bindCollectionToPage(document, options.page, collection, options)
      if (nextDoc.pages[options.page] !== undefined) {
        onWritePageSource?.(options.page, nextDoc.pages[options.page]!)
      }
      if (nextDoc.styles !== document.styles) {
        onWriteStylesSource?.(nextDoc.styles)
      }
      onStatusMessage?.(`Bound "${collection.name}" (${options.layout}) onto ${options.page}.`)
    },
    [document, onBindCmsCollection, onStatusMessage, onWritePageSource, onWriteStylesSource],
  )

  const auditReport = useMemo(
    () =>
      runPreflightAudit({
        document,
        selectedPage,
        findings,
        material,
        layoutReads,
      }),
    [document, selectedPage, findings, material, layoutReads],
  )

  const autoFixReport = useMemo(
    () =>
      runAutoFixAudit({
        document,
        page: selectedPage,
        layoutReads,
      }),
    [document, selectedPage, layoutReads],
  )

  // The same blended score the audit drawer leads with, so toolbar and drawer never disagree.
  const toolbarAuditScore = Math.round((auditReport.score + autoFixReport.score) / 2)

  const [remeasurePending, setRemeasurePending] = useState(false)
  const triggerResponsiveMeasure = useCallback(
    (targetPage: string, targetHash: string) => {
      if (!onCheckResponsive) return
      const gen = ++responsiveCheckGenRef.current
      setCheckingResponsive(true)
      void onCheckResponsive(targetPage)
        .then(reads => {
          if (responsiveCheckGenRef.current === gen) {
            setLayoutReadState({ page: targetPage, docHash: targetHash, reads })
          }
        })
        .finally(() => {
          if (responsiveCheckGenRef.current === gen) {
            setCheckingResponsive(false)
          }
        })
    },
    [onCheckResponsive],
  )

  useEffect(() => {
    if (!remeasurePending || !onCheckResponsive) return
    setRemeasurePending(false)
    triggerResponsiveMeasure(selectedPage, currentDocHash)
  }, [remeasurePending, onCheckResponsive, selectedPage, currentDocHash, triggerResponsiveMeasure])

  const handleAutoFixIssue = useCallback(
    (issue: AutoFixIssue) => {
      const hadMeasurements = Object.keys(layoutReads).length > 0
      if (onApplyAutoFixIssue) {
        onApplyAutoFixIssue(issue)
        if (hadMeasurements) setRemeasurePending(true)
        return
      }
      const patched = applyAutoFix(document, issue)
      if (patched.pages[selectedPage] !== document.pages[selectedPage]) {
        onWritePageSource?.(selectedPage, patched.pages[selectedPage]!)
      }
      if (patched.styles !== document.styles) {
        onWriteStylesSource?.(patched.styles)
      }
      if (hadMeasurements) setRemeasurePending(true)
      onStatusMessage?.(`Applied Auto-Fix: ${issue.fixLabel}.`)
    },
    [document, layoutReads, onApplyAutoFixIssue, onStatusMessage, onWritePageSource, onWriteStylesSource, selectedPage],
  )

  const handleAutoFixAll = useCallback(() => {
    const hadMeasurements = Object.keys(layoutReads).length > 0
    if (onApplyAllAutoFixes) {
      onApplyAllAutoFixes(selectedPage, layoutReads)
      if (hadMeasurements) setRemeasurePending(true)
      return
    }
    const res = applyAllSafeAutoFixes(document, selectedPage, layoutReads)
    if (res.document.pages[selectedPage] !== document.pages[selectedPage]) {
      onWritePageSource?.(selectedPage, res.document.pages[selectedPage]!)
    }
    if (res.document.styles !== document.styles) {
      onWriteStylesSource?.(res.document.styles)
    }
    if (hadMeasurements) setRemeasurePending(true)
    onStatusMessage?.(`Auto-Fixed ${res.fixedCount} safe issue${res.fixedCount === 1 ? '' : 's'}.`)
  }, [document, layoutReads, onApplyAllAutoFixes, onStatusMessage, onWritePageSource, onWriteStylesSource, selectedPage])

  const handleAuditFix = useCallback(
    (action: AuditFixAction) => {
      switch (action.kind) {
        case 'set-lang':
          onUpdatePageHead?.(action.page, { lang: action.lang })
          break
        case 'add-404':
          onAdd404Page?.()
          break
        case 'open-seo':
          onSelectPage(action.page)
          setSeoOpen(true)
          setAuditOpen(false)
          break
        case 'open-design':
          setAuditOpen(false)
          setDesignOpen(true)
          break
        case 'open-page':
          onSelectPage(action.page)
          setAuditOpen(false)
          break
      }
    },
    [onAdd404Page, onSelectPage, onUpdatePageHead],
  )

  const anyModalOpen =
    modalOpen ||
    mapOpen ||
    workOpen ||
    changesOpen ||
    questionsOpen ||
    sectionPickerOpen ||
    designOpen ||
    collectionsOpen ||
    auditOpen ||
    cloudOpen ||
    promise !== null

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      const inEditable = Boolean(
        typeof target?.closest === 'function' &&
          target.closest('input, textarea, select, [contenteditable]'),
      )
      // ⌘P is the site command palette; ⌘K acts as a clean fallback when not captured by the shell.
      const key = event.key.toLowerCase()
      if ((event.metaKey || event.ctrlKey) && (key === 'p' || key === 'k')) {
        if (compact || inEditable || anyModalOpen) return
        event.preventDefault()
        setFindOpen(open => !open)
        return
      }
      if (compact || !(event.metaKey || event.ctrlKey) || key !== 'm') return
      // Typing in the ask box, a page title or a file description is not a
      // request for the map.
      if (inEditable || modalOpen) return
      event.preventDefault()
      setMapOpen(open => !open)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [compact, anyModalOpen, modalOpen])

  // A tab that disappears must not leave the strip showing nothing.
  useEffect(() => {
    if (tab === 'data' && !showData) setTab('none')
  }, [tab, showData])

  const togglePage = useCallback(
    (path: string) => {
      onPageSelection(
        pageSelection.includes(path)
          ? pageSelection.filter(item => item !== path)
          : [...pageSelection, path],
      )
    },
    [pageSelection, onPageSelection],
  )

  /**
   * What "this" means for the next request, said in the rail.
   *
   * An element beats a page selection, and a page selection beats the page on
   * screen — so the person and the agent are never working from different
   * ideas of the scope.
   */
  const scopeHead = picked
    ? 'CHANGE THIS ELEMENT'
    : pageSelection.length > 1
      ? pageSelection.length === pages.length
        ? 'CHANGE THE WHOLE SITE'
        : `CHANGE THESE ${pageSelection.length} PAGES`
      : 'CHANGE THIS PAGE'
  const scopeHint = picked
    ? 'Only what you picked changes.'
    : pageSelection.length > 1
      ? `${pageSelection.length} pages change together.`
      : 'Only this page changes.'

  const submitRequest = useCallback(() => {
    const text = request.trim()
    if (!text || asking) return
    onAsk(text)
    setRequest('')
  }, [request, asking, onAsk])

  /** Where the selected element sits on the stage, and what it says. */
  const [pickedAt, setPickedAt] = useState<{
    text: string
    rect: { x: number; y: number; width: number; height: number }
  } | null>(null)

  const handlePick = useCallback(
    (
      path: string,
      label: string,
      at?: { text: string; rect?: { x: number; y: number; width: number; height: number } },
    ) => {
      onSelectElement({ page: selectedPage, path, label })
      setPicking(false)
      setPickedAt(at?.rect ? { text: at.text, rect: at.rect } : null)
    },
    [onSelectElement, selectedPage],
  )

  return (
    <Board $strip={tab !== 'none' && !compact}>
      {tab === 'none' ? null : (
      <Strip {...hidden}>
        {tab === 'pages' ? (
          <Files role="region" aria-label="Site pages">
            <PagesStripHead>
              <Meta>{pages.length} page{pages.length === 1 ? '' : 's'}</Meta>
              <ScopeButton type="button" onClick={onAddPage}>
                + New page
              </ScopeButton>
            </PagesStripHead>
            <PageTreeList>
              {pages.map((page, index) => {
                const active = page.path === selectedPage
                return (
                  <PageTreeRow key={page.path} $active={active}>
                    <PageTreeBtn
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        if (commitFrame.current) commitFrame.current(() => onSelectPage(page.path))
                        else onSelectPage(page.path)
                      }}
                    >
                      <PageTreeTitle>{page.title || page.path}</PageTreeTitle>
                      <PageTreePath>{urlPathFor(page.path)}</PageTreePath>
                    </PageTreeBtn>
                    <PageTreeOps>
                      <MiniIconBtn
                        type="button"
                        aria-label={`Move ${page.path} up`}
                        title="Move up"
                        disabled={index === 0}
                        onClick={() => onMovePage(index, index - 1)}
                      >
                        ↑
                      </MiniIconBtn>
                      <MiniIconBtn
                        type="button"
                        aria-label={`Move ${page.path} down`}
                        title="Move down"
                        disabled={index === pages.length - 1}
                        onClick={() => onMovePage(index, index + 1)}
                      >
                        ↓
                      </MiniIconBtn>
                      {onDuplicatePage ? (
                        <MiniIconBtn
                          type="button"
                          aria-label={`Duplicate ${page.path}`}
                          title="Duplicate page"
                          onClick={() => onDuplicatePage(page.path)}
                        >
                          ⧉
                        </MiniIconBtn>
                      ) : null}
                    </PageTreeOps>
                  </PageTreeRow>
                )
              })}
            </PageTreeList>
          </Files>
        ) : tab === 'data' ? (
          <Files>
            {!dataProvider ? (
              <Hint>
                {collections.length
                  ? 'This site stores records, but the host it publishes to does not. Choose one that does, or the collections will not ship.'
                  : 'The host this site publishes to does not store records.'}
              </Hint>
            ) : null}
            {!collections.length && hasForm ? (
              <Hint>
                A page here has a form and there is nowhere for it to send
                anything yet. Ask for a collection — “store these enquiries:
                name, email, message” — and the form can post to it.
              </Hint>
            ) : null}
            {collections.map(collection => (
              <DataCard key={collection.name} {...collectionRefs(collection.name)}>
                <CardName>{collection.name}</CardName>
                <Mono>
                  {collection.fields.length} field
                  {collection.fields.length === 1 ? '' : 's'} ·{' '}
                  {collection.access.insert === 'public' ? 'anyone submits' : 'owner only'}
                  {collection.access.read === 'public' ? ' · public' : ''}
                </Mono>
                <FieldList>
                  {collection.fields.map(field => (
                    <FieldLine key={field.name}>
                      {field.name}
                      <FieldType>{field.type}</FieldType>
                    </FieldLine>
                  ))}
                </FieldList>
                <Scope>
                  <ScopeButton
                    type="button"
                    disabled={collection.access.insert !== 'public'}
                    title={
                      collection.access.insert === 'public'
                        ? `Put a form on ${selectedPage}`
                        : 'This collection does not accept public submissions'
                    }
                    onClick={() => onAddFormForCollection(collection.name)}
                  >
                    Add a form here
                  </ScopeButton>
                  {confirmDeleteCollection === collection.name ? (
                    <>
                      <DangerButton
                        type="button"
                        onClick={() => {
                          setConfirmDeleteCollection(null)
                          onDeleteCollection(collection.name)
                        }}
                      >
                        Confirm remove
                      </DangerButton>
                      <ScopeButton
                        type="button"
                        onClick={() => setConfirmDeleteCollection(null)}
                      >
                        Cancel
                      </ScopeButton>
                    </>
                  ) : (
                    <DangerButton
                      type="button"
                      onClick={() => setConfirmDeleteCollection(collection.name)}
                    >
                      Remove
                    </DangerButton>
                  )}
                </Scope>
              </DataCard>
            ))}
            {dataProvider?.requiresAccount && collections.length ? (
              <Hint>{dataProvider.accountNote}</Hint>
            ) : null}
          </Files>
        ) : (
          <Files>
            {material.length ? (
              <>
                {/*
                  A description is what drafting composes from — a file
                  without one is a file the site will use badly. The model
                  writes the missing ones by looking; any can be corrected by
                  hand, and a hand edit is kept as the author's.
                */}
                {agents && material.some(
                  item => item.kind === 'image' && !item.description.trim(),
                ) ? (
                  <GhostButton
                    type="button"
                    disabled={describing}
                    onClick={onDescribeAll}
                  >
                    {describing ? 'Looking…' : 'Describe them for me'}
                  </GhostButton>
                ) : null}
                {onCleanUnusedAssets && unusedAssetNames.length > 0 ? (
                  confirmCleanUnused ? (
                    <Scope>
                      <DangerButton
                        type="button"
                        onClick={() => {
                          setConfirmCleanUnused(false)
                          onCleanUnusedAssets(unusedAssetNames)
                        }}
                      >
                        Delete {unusedAssetNames.length} unused
                      </DangerButton>
                      <ScopeButton type="button" onClick={() => setConfirmCleanUnused(false)}>
                        Cancel
                      </ScopeButton>
                    </Scope>
                  ) : (
                    <GhostButton type="button" onClick={() => setConfirmCleanUnused(true)}>
                      Clean unused assets ({unusedAssetNames.length})
                    </GhostButton>
                  )
                ) : null}
                {material.map(item => (
                  <FileRow key={item.name} {...assetRefs(item.name, nameOf(item))}>
                    {previews[item.name] ? (
                      <FileThumb src={previews[item.name]} alt="" />
                    ) : (
                      <FileKind>{item.kind}</FileKind>
                    )}
                    <FileBody>
                      <CalledRow>
                        <LocalCalledInput
                          fileName={item.name}
                          alias={item.alias ?? ''}
                          onCommit={value => onRenameFile(item.name, value)}
                        />
                        <FileUse>{fileUse(item.name)}</FileUse>
                      </CalledRow>
                      <FileName title={item.name}>{item.name}</FileName>
                      <DescriptionInput
                        value={item.description}
                        placeholder="What does this show?"
                        aria-label={`Description of ${item.name}`}
                        onChange={event =>
                          onDescribe(item.name, event.currentTarget.value)
                        }
                      />
                      <RoleSelect
                        value={item.role ?? 'content'}
                        aria-label={`What ${item.name} is for`}
                        $set={(item.role ?? 'content') !== 'content'}
                        onChange={event =>
                          onSetRole(item.name, event.currentTarget.value as AssetRole)
                        }
                      >
                        {ASSET_ROLES.map(role => (
                          <option key={role.id} value={role.id}>
                            {role.label}
                          </option>
                        ))}
                      </RoleSelect>
                      <Scope>
                        <ScopeButton
                          type="button"
                          title={`Copy assets/${item.name}`}
                          onClick={() => {
                            const refText = `assets/${item.name}`
                            void navigator.clipboard?.writeText(refText).catch(() => {})
                            setCopiedAssetRef(item.name)
                            if (copiedAssetTimerRef.current !== null) {
                              window.clearTimeout(copiedAssetTimerRef.current)
                            }
                            copiedAssetTimerRef.current = window.setTimeout(() => {
                              copiedAssetTimerRef.current = null
                              setCopiedAssetRef(current => (current === item.name ? null : current))
                            }, 1600)
                          }}
                        >
                          {copiedAssetRef === item.name ? 'Copied' : 'Copy ref'}
                        </ScopeButton>
                        {onDeleteAsset ? (
                          confirmDeleteAsset === item.name ? (
                            <>
                              <DangerButton
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteAsset(null)
                                  onDeleteAsset(item.name)
                                }}
                              >
                                Confirm
                              </DangerButton>
                              <ScopeButton
                                type="button"
                                onClick={() => setConfirmDeleteAsset(null)}
                              >
                                Cancel
                              </ScopeButton>
                            </>
                          ) : (
                            <DangerButton
                              type="button"
                              onClick={() => setConfirmDeleteAsset(item.name)}
                            >
                              Delete
                            </DangerButton>
                          )
                        ) : null}
                      </Scope>
                    </FileBody>
                  </FileRow>
                ))}
              </>
            ) : (
              <Hint>
                Images, a logo, anything the site is made from. Reference one
                from a page as <code>assets/name.png</code>.
              </Hint>
            )}
            <GhostButton type="button" onClick={onAddFiles}>
              Add files…
            </GhostButton>
          </Files>
        )}
      </Strip>
      )}

      <Middle {...part('middle')}>
        {compact ? (
          <CompactPageBar
            pages={pages}
            selectedPage={selectedPage}
            onSelectPage={page => {
              if (commitFrame.current) commitFrame.current(() => onSelectPage(page))
              else onSelectPage(page)
            }}
            status={status}
            statusAction={statusAction}
          />
        ) : null}
        <Head {...hidden}>
          <Tabs>
            <Tab
              type="button"
              data-active={tab === 'pages' ? '' : undefined}
              onClick={() => setTab(current => (current === 'pages' ? 'none' : 'pages'))}
              title="Browse, switch, duplicate and reorder pages"
            >
              Pages
            </Tab>
            {agents ? (
              <Tab
                type="button"
                onClick={() => setQuestionsOpen(true)}
                title="Put a reader's question to the site and see whether it answers"
              >
                Ask
              </Tab>
            ) : null}
            <Tab
              type="button"
              onClick={() => setFindOpen(true)}
              title="Find a page, build a promise, or run a command (⌘P / ⌘K)"
            >
              Find
            </Tab>
            <Tab
              type="button"
              onClick={() => setMapOpen(true)}
              title="The whole site, as its links draw it (⌘M)"
            >
              Map
            </Tab>
            <Tab
              type="button"
              data-active={tab === 'files' ? '' : undefined}
              onClick={() => setTab(current => (current === 'files' ? 'none' : 'files'))}
            >
              Files
            </Tab>
            {showData ? (
              <Tab
                type="button"
                data-active={tab === 'data' ? '' : undefined}
                onClick={() => setTab(current => (current === 'data' ? 'none' : 'data'))}
              >
                Data
              </Tab>
            ) : null}
          </Tabs>
          <Sep aria-hidden />
          {onInsertSection ? (
            <ToolbarButton
              type="button"
              title="Insert a responsive Swiss-editorial HTML section into this page"
              onClick={() => setSectionPickerOpen(true)}
            >
              Insert section
            </ToolbarButton>
          ) : null}
          {onApplyDesignTokens ? (
            <ToolbarButton
              type="button"
              data-active={designOpen ? '' : undefined}
              title="Edit colour tokens, WCAG contrast, fonts, measure and presets"
              onClick={() => setDesignOpen(true)}
            >
              Design
            </ToolbarButton>
          ) : null}
          <ToolbarButton
            type="button"
            data-testid="toolbar-collections-btn"
            data-active={collectionsOpen ? '' : undefined}
            title="Manage Local Markdown & JSON Collections CMS, page bindings, RSS & sitemap"
            onClick={() => setCollectionsOpen(true)}
          >
            Collections
          </ToolbarButton>
          <ToolbarButton
            type="button"
            data-testid="toolbar-audit-btn"
            data-active={auditOpen ? '' : undefined}
            title={`Pre-flight SEO, accessibility and Desktop/Mobile Auto-Fix audit (${toolbarAuditScore}/100)`}
            onClick={() => setAuditOpen(true)}
          >
            Audit · <ToolbarScore>{toolbarAuditScore}</ToolbarScore>
          </ToolbarButton>
          <ToolbarButton
            type="button"
            data-active={liveDataOpen ? '' : undefined}
            title="Bind or refresh live KPIs & tables from PureSheets / PureCloud"
            onClick={() => setLiveDataOpen(true)}
          >
            Live data
          </ToolbarButton>
          <ToolbarButton
            type="button"
            data-active={cloudOpen ? '' : undefined}
            title="Publish to PureCloud /s/ link, roll back versions, and read form submissions"
            onClick={() => setCloudOpen(true)}
          >
            Cloud link
          </ToolbarButton>
          <span style={{ flex: 1 }} />
          <Meta>
            {pages.length} page{pages.length === 1 ? '' : 's'} ·{' '}
            {frame.width}×{frame.height}
            {errors.length ? ` · ${errors.length} to fix` : ''}
          </Meta>
          <DraftChip
            type="button"
            $live={draft.matchesLive}
            onClick={() => setChangesOpen(true)}
            title={
              draft.matchesLive
                ? 'Everything here is what readers have'
                : 'What readers would notice when this is published'
            }
          >
            <span className="dot" />
            {draftSummary(draft)}
          </DraftChip>
          {graph.promised.length ? (
            <PromisedChip
              type="button"
              onClick={() => setWorkOpen(true)}
              title="Pages the writing promises that nobody has built yet"
            >
              {graph.promised.length} to build
            </PromisedChip>
          ) : null}
          {/*
            The preview's honesty, in one word. Verified means every page was
            measured in a visible frame with its fonts loaded and nothing the
            checker knows of will break once live. Being checked names why
            not yet — and is a button, because "check again now" is the
            thing to do about it.
          */}
          <Badge
            type="button"
            $state={verification.state}
            title={
              verification.reasons.join('\n') ||
              'Every page measured in a visible frame with fonts loaded; nothing here will be broken once it is live.'
            }
            onClick={verification.state === 'checking' ? onRecheck : undefined}
            aria-live="polite"
          >
            {verificationBadge(verification)}
          </Badge>
          {brandChip ? (
            <BrandChip type="button" title={brandChip.title} onClick={onOpenBrand}>
              {brandChip.label}
            </BrandChip>
          ) : null}
          {output ? (
            <>
              <Sep aria-hidden />
              {onWritePageSource || onWriteStylesSource ? (
                <ToolbarButton
                  type="button"
                  data-active={sourceOpen ? '' : undefined}
                  title="Edit the current page HTML and shared stylesheet directly"
                  onClick={() => openSourceDrawer(!sourceOpen)}
                >
                  Source
                </ToolbarButton>
              ) : null}
              <ToolbarButton type="button" title="Reveal page HTML file in file manager" onClick={onOpenHtml}>
                HTML
              </ToolbarButton>
              <ToolbarButton type="button" onClick={onOpenInBrowser}>
                Open in browser
              </ToolbarButton>
              <ToolbarButton type="button" disabled={exporting} title="Save the current page as a printable PDF for review" onClick={() => onExport('pdf')}>
                {exporting ? 'Exporting…' : 'Export PDF'}
              </ToolbarButton>
              <ToolbarButton type="button" disabled={exporting} title="Save the full current page as a PNG at the preview width" onClick={() => onExport('png')}>
                Export PNG
              </ToolbarButton>
              <PrimaryButton type="button" onClick={onPublish}>
                Publish…
              </PrimaryButton>
            </>
          ) : null}
        </Head>

        <Stage ref={stageRef} {...part('stage')}>
          {/* The viewport fills the stage; the page scrolls inside the iframe. */}
          {!compact && side === 'live' ? (
            <CompareColumn>
              <SideLabel $live>
                <span className="dot" />
                Live · {urlPathFor(selectedPage)}
              </SideLabel>
              <StagePage style={{ width: frame.width * zoom }}>
                {livePage && livePage.page === selectedPage && livePage.status === 'loaded' && livePage.html !== null ? (
                  <PageFrame
                    html={livePage.html}
                    styles=""
                    assets={{}}
                    page={selectedPage}
                    externalBaseUrl={liveUrl ?? undefined}
                    width={frame.width}
                    height={frame.height}
                    scale={zoom}
                    interactive
                    colorScheme={colorScheme}
                  />
                ) : (
                  <Waiting style={{ width: frame.width * zoom, height: frame.height * zoom }}>
                    {!liveUrl
                      ? 'This page is not published yet.'
                      : livePage?.page === selectedPage && livePage.status === 'error'
                        ? 'Live page unavailable (offline or not published at this path).'
                        : 'Loading live page…'}
                  </Waiting>
                )}
              </StagePage>
            </CompareColumn>
          ) : !compact && side === 'both' ? (
            (() => {
              const splitZoom = Math.min(
                zoom,
                stageSize.width > 0 ? Math.max(0.2, (stageSize.width - 16) / 2 / frame.width) : zoom,
              )
              return (
                <CompareGrid>
                  <CompareColumn>
                    <SideLabel>
                      <span className="dot" />
                      Draft
                    </SideLabel>
                    <StagePage
                      data-video-drop-surface
                      style={{ width: frame.width * splitZoom }}
                      {...withOpenSurface(selectedRefs)}
                      {...part('page')}
                    >
                      <PageFrame
                        html={html}
                        styles={document.styles}
                        assets={previews}
                        page={selectedPage}
                        width={frame.width}
                        height={frame.height}
                        scale={splitZoom}
                        interactive
                        knownPages={graph.pages}
                        onNavigate={(to, state) => {
                          if (state === 'promised') openPromise(to)
                          else onSelectPage(to)
                        }}
                        picking={picking}
                        highlight={highlight}
                        onPick={handlePick}
                        onEdit={(path, outerHtml) =>
                          onEditElement(selectedPage, path, outerHtml)
                        }
                        colorScheme={colorScheme}
                      />
                      {selection && selection.page === selectedPage && pickedAt ? (
                        <SelectionAsk
                          document={document}
                          page={selectedPage}
                          label={selection.label || 'thing'}
                          text={pickedAt.text}
                          at={{
                            x: pickedAt.rect.x * splitZoom,
                            y: pickedAt.rect.y * splitZoom,
                            width: pickedAt.rect.width * splitZoom,
                            height: pickedAt.rect.height * splitZoom,
                          }}
                          bounds={{ width: frame.width * splitZoom, height: frame.height * splitZoom }}
                          busy={asking}
                          agents={agents}
                          onAsk={request => {
                            setPickedAt(null)
                            onAsk(request)
                          }}
                          onLink={href => {
                            setPickedAt(null)
                            onLinkSelection(selectedPage, selection.path, href)
                          }}
                          onDismiss={() => {
                            setPickedAt(null)
                            onSelectElement(null)
                          }}
                        />
                      ) : null}
                    </StagePage>
                  </CompareColumn>
                  <CompareColumn>
                    <SideLabel $live>
                      <span className="dot" />
                      Live
                    </SideLabel>
                    <StagePage style={{ width: frame.width * splitZoom }}>
                      {livePage && livePage.page === selectedPage && livePage.status === 'loaded' && livePage.html !== null ? (
                        <PageFrame
                          html={livePage.html}
                          styles=""
                          assets={{}}
                          page={selectedPage}
                          externalBaseUrl={liveUrl ?? undefined}
                          width={frame.width}
                          height={frame.height}
                          scale={splitZoom}
                          interactive
                          colorScheme={colorScheme}
                        />
                      ) : (
                        <Waiting style={{ width: frame.width * splitZoom, height: frame.height * splitZoom }}>
                          {!liveUrl
                            ? 'Not published yet.'
                            : livePage?.page === selectedPage && livePage.status === 'error'
                              ? 'Live page unavailable (offline or not published at this path).'
                              : 'Loading live page…'}
                        </Waiting>
                      )}
                    </StagePage>
                  </CompareColumn>
                </CompareGrid>
              )
            })()
          ) : (
          <StagePage data-video-drop-surface style={{ width: frame.width * zoom }} {...withOpenSurface(selectedRefs)} {...part('page')}>
            <PageFrame
              html={html}
              styles={document.styles}
              assets={previews}
              page={selectedPage}
              width={frame.width}
              height={frame.height}
              scale={zoom}
              interactive
              knownPages={graph.pages}
              onNavigate={(to, state) => {
                if (state === 'promised') {
                  if (!compact) openPromise(to)
                } else onSelectPage(to)
              }}
              picking={picking && !compact}
              editInPlace={compact}
              commitRef={commitFrame}
              highlight={highlight}
              onPick={handlePick}
              onEdit={(path, outerHtml, from) =>
                onEditElement(compact && from ? from : selectedPage, path, outerHtml)
              }
              colorScheme={compact ? undefined : colorScheme}
            />
            {pageIsBlank ? <BlankPage>Nothing on this page yet.</BlankPage> : null}
            {!compact && selection && selection.page === selectedPage && pickedAt ? (
            <SelectionAsk
              document={document}
              page={selectedPage}
              label={selection.label || 'thing'}
              text={pickedAt.text}
              at={{
                x: pickedAt.rect.x * zoom,
                y: pickedAt.rect.y * zoom,
                width: pickedAt.rect.width * zoom,
                height: pickedAt.rect.height * zoom,
              }}
              bounds={{ width: frame.width * zoom, height: frame.height * zoom }}
              busy={asking}
              agents={agents}
              onAsk={request => {
                setPickedAt(null)
                onAsk(request)
              }}
              onLink={href => {
                setPickedAt(null)
                onLinkSelection(selectedPage, selection.path, href)
              }}
              onDismiss={() => {
                setPickedAt(null)
                onSelectElement(null)
              }}
            />
          ) : null}
          </StagePage>
          )}
        </Stage>

        {sourceOpen && !compact ? (
          <SourceDrawer role="region" data-site-overlay="" aria-label="HTML and CSS source editor">
            <SourceHead>
              <Sides role="tablist" aria-label="Source file">
                <SideButton
                  type="button"
                  role="tab"
                  aria-selected={sourceTab === 'html'}
                  aria-pressed={sourceTab === 'html'}
                  onClick={() => switchSourceTab('html')}
                >
                  {selectedPage}
                </SideButton>
                <SideButton
                  type="button"
                  role="tab"
                  aria-selected={sourceTab === 'css'}
                  aria-pressed={sourceTab === 'css'}
                  onClick={() => switchSourceTab('css')}
                >
                  styles/site.css
                </SideButton>
              </Sides>
              <span style={{ flex: 1 }} />
              <ScopeButton
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(sourceDraft).catch(() => {})
                  setCopiedHtml(true)
                  if (copiedHtmlTimerRef.current !== null) {
                    window.clearTimeout(copiedHtmlTimerRef.current)
                  }
                  copiedHtmlTimerRef.current = window.setTimeout(() => {
                    copiedHtmlTimerRef.current = null
                    setCopiedHtml(false)
                  }, 1600)
                }}
              >
                {copiedHtml ? 'Copied' : sourceTab === 'html' ? 'Copy HTML' : 'Copy CSS'}
              </ScopeButton>
              <PrimaryButton
                type="button"
                onClick={() => {
                  if (sourceTab === 'html') onWritePageSource?.(selectedPage, sourceDraft)
                  else onWriteStylesSource?.(sourceDraft)
                  setSourceDirty(false)
                }}
              >
                Apply
              </PrimaryButton>
              <ScopeButton type="button" onClick={() => openSourceDrawer(false)}>
                Close
              </ScopeButton>
            </SourceHead>
            <SourceEditor
              value={sourceDraft}
              spellCheck={false}
              aria-label={sourceTab === 'html' ? `HTML source for ${selectedPage}` : 'CSS source for styles/site.css'}
              onChange={event => {
                setSourceDraft(event.currentTarget.value)
                setSourceDirty(true)
              }}
            />
          </SourceDrawer>
        ) : null}

        <Foot {...hidden}>
          {document.manifest.published?.url ? (
            <Sides role="group" aria-label="Which site to show">
              {(['draft', 'both', 'live'] as const).map(option => (
                <SideButton
                  key={option}
                  type="button"
                  aria-pressed={side === option}
                  onClick={() => setSide(option)}
                >
                  {option === 'draft' ? 'Draft' : option === 'both' ? 'Side by side' : 'Live'}
                </SideButton>
              ))}
            </Sides>
          ) : null}
          <Sizes>
            {VIEWPORTS.map(item => (
              <SizeButton
                key={item.id}
                type="button"
                $on={item.id === viewport}
                title={item.id==='desktop'?'Fill available space':`${item.width}px wide`}
                onClick={() => onViewport(item.id)}
              >
                {item.label}
              </SizeButton>
            ))}
          </Sizes>
          <Sizes role="group" aria-label="Preview color scheme">
            <SizeButton
              type="button"
              $on={colorScheme === 'light'}
              title="Preview in light color scheme"
              onClick={() => setColorScheme('light')}
            >
              Light
            </SizeButton>
            <SizeButton
              type="button"
              $on={colorScheme === 'dark'}
              title="Preview in dark color scheme"
              onClick={() => setColorScheme('dark')}
            >
              Dark
            </SizeButton>
          </Sizes>
          {onUndo || onRedo ? (
            <Sizes>
              {onUndo ? (
                <SizeButton type="button" $on={false} disabled={!canUndo} title="Undo (⌘Z)" onClick={onUndo}>
                  Undo
                </SizeButton>
              ) : null}
              {onRedo ? (
                <SizeButton type="button" $on={false} disabled={!canRedo} title="Redo (⇧⌘Z)" onClick={onRedo}>
                  Redo
                </SizeButton>
              ) : null}
            </Sizes>
          ) : null}
          <span style={{ flex: 1 }} />
          <PickToggle type="button" $on={picking} onClick={() => setPicking(!picking)}>
            {picking ? 'Picking elements' : 'Pick elements'}
          </PickToggle>
        </Foot>

        <StatusFoot {...hidden}>
          <Mono role="status">
            {status || urlPathFor(selectedPage)}
            {zoom < 1 ? ` · ${Math.round(zoom * 100)}% of ${frame.width}px` : ''}
          </Mono>
          {statusAction ? (
            <StatusAction
              type="button"
              title={statusAction.title}
              aria-label={statusAction.title ?? statusAction.label}
              onClick={statusAction.onClick}
            >
              {statusAction.label}
            </StatusAction>
          ) : null}
        </StatusFoot>
      </Middle>

      <Rail {...hidden}>
        <RailHead>
          <Mono>{selectedPage}</Mono>
          <span style={{ flex: 1 }} />
          <Faint>{urlPathFor(selectedPage)}</Faint>
        </RailHead>

        <Field {...selectedRefs}>
          <Label htmlFor="page-title">Page title</Label>
          <Input
            id="page-title"
            value={titleDraft}
            onChange={event => setTitleDraft(event.currentTarget.value)}
            onBlur={commitTitle}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                event.currentTarget.blur()
              }
            }}
          />
        </Field>

        <Ops>
          <ScopeButton
            type="button"
            title="Earlier in the list here. The menu readers see is the links in each page's header."
            disabled={pages.findIndex(page => page.path === selectedPage) <= 0}
            onClick={() => {
              const index = pages.findIndex(page => page.path === selectedPage)
              onMovePage(index, index - 1)
            }}
          >
            ↑ Move
          </ScopeButton>
          <ScopeButton
            type="button"
            title="Later in the list here. The menu readers see is the links in each page's header."
            disabled={
              pages.findIndex(page => page.path === selectedPage) >= pages.length - 1
            }
            onClick={() => {
              const index = pages.findIndex(page => page.path === selectedPage)
              onMovePage(index, index + 1)
            }}
          >
            ↓ Move
          </ScopeButton>
          {confirmDeletePage ? (
            <DangerButton
              type="button"
              onClick={() => {
                setConfirmDeletePage(false)
                onDeletePage(selectedPage)
              }}
            >
              Confirm
            </DangerButton>
          ) : (
            <DangerButton
              type="button"
              disabled={pages.length <= 1}
              onClick={() => setConfirmDeletePage(true)}
            >
              Delete
            </DangerButton>
          )}
        </Ops>

        {confirmDeletePage ? (
          <Scope>
            <Faint>Delete {selectedPage}?</Faint>
            <ScopeButton type="button" onClick={() => setConfirmDeletePage(false)}>
              Cancel
            </ScopeButton>
          </Scope>
        ) : null}

        {onDuplicatePage || onRenamePage ? (
          <Scope>
            {onDuplicatePage ? (
              <ScopeButton
                type="button"
                title="Make a copy of this page keeping its layout, header and footer"
                onClick={() => onDuplicatePage(selectedPage)}
              >
                Duplicate
              </ScopeButton>
            ) : null}
            {onRenamePage ? (
              <ScopeButton
                type="button"
                title="Change this page's slug/path and update internal links"
                onClick={() => {
                  setSlugDraft(selectedPage)
                  setRenamingSlug(open => !open)
                }}
              >
                Rename slug
              </ScopeButton>
            ) : null}
          </Scope>
        ) : null}

        {renamingSlug && onRenamePage ? (
          <Field>
            <Label htmlFor="page-slug">Page path / slug</Label>
            <Input
              id="page-slug"
              value={slugDraft}
              placeholder="about or pricing.html"
              onChange={event => setSlugDraft(event.currentTarget.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  if (slugDraft.trim() && slugDraft.trim() !== selectedPage) {
                    onRenamePage(selectedPage, slugDraft.trim())
                  }
                  setRenamingSlug(false)
                }
                if (event.key === 'Escape') {
                  setRenamingSlug(false)
                }
              }}
            />
            <Scope>
              <ScopeButton
                type="button"
                onClick={() => {
                  if (slugDraft.trim() && slugDraft.trim() !== selectedPage) {
                    onRenamePage(selectedPage, slugDraft.trim())
                  }
                  setRenamingSlug(false)
                }}
              >
                Apply rename
              </ScopeButton>
              <ScopeButton type="button" onClick={() => setRenamingSlug(false)}>
                Cancel
              </ScopeButton>
            </Scope>
          </Field>
        ) : null}

        {onUpdatePageHead ? (
          <>
            <FileDrawer>
              <Disclosure
                type="button"
                aria-expanded={seoOpen}
                onClick={() => setSeoOpen(open => !open)}
              >
                <Caret $open={seoOpen}>▸</Caret>
                <Meta>Page head &amp; SEO</Meta>
              </Disclosure>
            </FileDrawer>
            {seoOpen ? (
              <PageSeoEditor
                html={html}
                page={selectedPage}
                onUpdate={patch => onUpdatePageHead(selectedPage, patch)}
              />
            ) : null}
          </>
        ) : null}

        {picked ? (
          <>
            <SectionLabel {...elementRefs(picked.path, picked.label || 'Selected element')}>
              SELECTED · {picked.label}
            </SectionLabel>
            <ElementQuickControls
              html={html}
              picked={picked}
              material={material}
              onText={text => onSetElementText(selectedPage, picked.path, text)}
              onSrc={src => onSetElementSrc(selectedPage, picked.path, src)}
              onMove={onMoveElement ? dir => onMoveElement(selectedPage, picked.path, dir) : undefined}
              onDuplicate={onDuplicateElement ? () => onDuplicateElement(selectedPage, picked.path) : undefined}
              onDelete={onDeleteElement ? () => onDeleteElement(selectedPage, picked.path) : undefined}
              onSetLink={onSetElementLink ? input => onSetElementLink(selectedPage, picked.path, input) : undefined}
              onSetAlt={onSetElementAlt ? alt => onSetElementAlt(selectedPage, picked.path, alt) : undefined}
              onSetLayout={onSetElementLayout ? patch => onSetElementLayout(selectedPage, picked.path, patch) : undefined}
              onClear={() => onSelectElement(null)}
            />
          </>
        ) : null}

        {pageFindings.length || pageNotes.length ? (
          <>
            <SectionLabel>THIS PAGE</SectionLabel>
            <Findings>
              {pageFindings.map((finding, index) => (
                <Finding key={`${finding.code}-${index}`} $error={finding.severity === 'error'}>
                  <strong>{finding.message}</strong>
                  <span>{finding.fix}</span>
                </Finding>
              ))}
              {pageNotes.map(note => (
                <Finding key={note} $error={verification.pages[selectedPage]?.state === 'failed'}>
                  <strong>{note}</strong>
                </Finding>
              ))}
            </Findings>
          </>
        ) : null}

        {agents ? (
          <>
            <SectionLabel>{scopeHead}</SectionLabel>
            <Scope>
              <ScopeButton
                type="button"
                onClick={() =>
                  onPageSelection(
                    pageSelection.length === pages.length
                      ? []
                      : pages.map(page => page.path),
                  )
                }
              >
                {pageSelection.length === pages.length
                  ? 'Whole site'
                  : 'Select all pages'}
              </ScopeButton>
              {pageSelection.length ? (
                <ScopeButton type="button" onClick={() => onPageSelection([])}>
                  Clear ({pageSelection.length})
                </ScopeButton>
              ) : null}
            </Scope>
          </>
        ) : null}
        <FileDrawer>
          <Disclosure
            type="button"
            disabled={!revisions.length}
            aria-expanded={historyOpen && revisions.length > 0}
            onClick={() => setHistoryOpen(open => !open)}
          >
            <Caret $open={historyOpen && revisions.length > 0}>▸</Caret>
            <Meta>
              {revisions.length
                ? `History · ${revisions.length} version${revisions.length === 1 ? '' : 's'}`
                : 'No history yet'}
            </Meta>
          </Disclosure>
        </FileDrawer>
        {historyOpen && revisions.length ? (
          <HistoryRows>
            <Faint>
              Each entry is the whole site before that change. Restoring keeps
              the current version too, and never changes where the site is
              published.
            </Faint>
            {revisions.map(entry => {
              const label = revisionLabel(entry, historyNow)
              return (
                <HistoryRow key={entry.file} {...revisionRefs(entry.file, label)}>
                  <HistoryLabel title={`${entry.file} · ${entry.textChars} text chars`}>
                    {label}
                  </HistoryLabel>
                  <ScopeButton
                    type="button"
                    aria-label={`Restore the version from ${label}`}
                    title={`Put back the version from ${label} (${entry.textChars} text chars)`}
                    onClick={() => onRestoreRevision(entry.file)}
                  >
                    Restore
                  </ScopeButton>
                </HistoryRow>
              )
            })}
          </HistoryRows>
        ) : null}
        <FileDrawer>
          <Disclosure
            type="button"
            disabled={!material.length}
            aria-expanded={filesOpen && material.length > 0}
            onClick={() => setFilesOpen(open => !open)}
          >
            <Caret $open={filesOpen && material.length > 0}>▸</Caret>
            <Meta>
              {material.length
                ? `${material.length} file${material.length === 1 ? '' : 's'}`
                : 'No files yet'}
            </Meta>
          </Disclosure>
          <span style={{ flex: 1 }} />
          <ScopeButton type="button" onClick={onAddFiles}>
            Add files…
          </ScopeButton>
        </FileDrawer>
        {material.length > 0 && filesOpen ? (
          <AssetRow>
            {material.map(item => (
              <AssetChip
                key={item.name}
                {...assetRefs(item.name, nameOf(item))}
                type="button"
                title={item.reference}
                onClick={() =>
                  setRequest(current =>
                    current.includes(item.reference)
                      ? current
                      : `${current}${current.trim() ? ' ' : ''}${item.reference} `,
                  )
                }
              >
                {previews[item.name] ? (
                  <AssetThumb src={previews[item.name]} alt="" />
                ) : (
                  <AssetKind>{item.kind}</AssetKind>
                )}
                <AssetName>{item.name}</AssetName>
              </AssetChip>
            ))}
          </AssetRow>
        ) : null}

        {agents ? (
          <AskBox>
            <AskInput
              value={request}
              placeholder={
                picked
                  ? 'Make this two lines, and give it more room above…'
                  : pageSelection.length > 1
                    ? 'Give every one of these the same footer…'
                    : 'Add an about page with the three services…'
              }
              spellCheck={false}
              onChange={event => setRequest(event.currentTarget.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault()
                  submitRequest()
                }
              }}
            />
            <AskBoxFoot>
              <AskHint>{asking ? 'Working…' : scopeHint}</AskHint>
              <span style={{ flex: 1 }} />
              <Kbd>⌘⏎</Kbd>
              <SendButton
                type="button"
                aria-label="Send"
                disabled={!request.trim() || asking}
                onClick={submitRequest}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M22 2 11 13" />
                  <path d="M22 2 15 22l-4-9-9-4z" />
                </svg>
              </SendButton>
            </AskBoxFoot>
          </AskBox>
        ) : null}
      </Rail>
      {questionsOpen && !compact ? (
        <QuestionsSheet
          document={document}
          graph={graph}
          onOpenPage={page => {
            setQuestionsOpen(false)
            onSelectPage(page)
          }}
          onBuildPromise={path => {
            setQuestionsOpen(false)
            openPromise(path)
          }}
          onAsk={request => {
            setQuestionsOpen(false)
            onAsk(request)
          }}
          onClose={() => setQuestionsOpen(false)}
        />
      ) : null}

      {findOpen && !compact ? (
        <CommandPalette
          document={document}
          graph={graph}
          onOpenPage={onSelectPage}
          onBuildPromise={openPromise}
          onOpenMap={() => setMapOpen(true)}
          onOpenWork={() => setWorkOpen(true)}
          onAddPage={onAddPage}
          onInsertSection={onInsertSection ? () => setSectionPickerOpen(true) : undefined}
          onOpenCollections={() => setCollectionsOpen(true)}
          onOpenDesign={onApplyDesignTokens ? () => setDesignOpen(true) : undefined}
          onOpenAudit={() => setAuditOpen(true)}
          onOpenCloudShare={() => setCloudOpen(true)}
          onTogglePagesRail={() => setTab(current => (current === 'pages' ? 'none' : 'pages'))}
          onSwitchViewport={onViewport}
          onToggleSource={
            onWritePageSource || onWriteStylesSource
              ? () => openSourceDrawer(!sourceOpen)
              : undefined
          }
          onPublish={output ? onPublish : undefined}
          onAsk={agents ? onAsk : undefined}
          onClose={() => setFindOpen(false)}
        />
      ) : null}

      {onInsertSection && !compact ? (
        <SectionPickerModal
          open={sectionPickerOpen}
          pageName={selectedPage}
          onInsert={sectionId => onInsertSection(selectedPage, sectionId)}
          onClose={() => setSectionPickerOpen(false)}
        />
      ) : null}

      {onApplyDesignTokens && !compact ? (
        <DesignStudioDrawer
          open={designOpen}
          styles={document.styles}
          onApply={onApplyDesignTokens}
          onClose={() => setDesignOpen(false)}
        />
      ) : null}

      {!compact ? (
        <CollectionsCmsDrawer
          open={collectionsOpen}
          document={document}
          pages={pages}
          selectedPage={selectedPage}
          collections={cmsCollections}
          onSaveCollections={handleSaveCmsCollections}
          onBindCollectionToPage={handleBindCmsCollection}
          onGenerateDetailPages={(collection, options) => {
            if (onGenerateCmsDetailPages) {
              onGenerateCmsDetailPages(collection, options)
            } else {
              onStatusMessage?.(`Generated ${collection.items.length} detail pages for "${collection.name}".`)
            }
          }}
          onClose={() => setCollectionsOpen(false)}
        />
      ) : null}

      {!compact ? (
        <PreflightAuditDrawer
          open={auditOpen}
          report={auditReport}
          autoFixReport={autoFixReport}
          pageHtml={html}
          styles={document.styles}
          assets={previews}
          checkingResponsive={checkingResponsive}
          onRunResponsiveCheck={
            onCheckResponsive
              ? () => triggerResponsiveMeasure(selectedPage, currentDocHash)
              : undefined
          }
          onFix={handleAuditFix}
          onAutoFixIssue={handleAutoFixIssue}
          onAutoFixAll={handleAutoFixAll}
          onClose={() => setAuditOpen(false)}
        />
      ) : null}

      {!compact ? (
        <CloudShareDrawer
          open={cloudOpen}
          document={document}
          previews={previews}
          onOpenUrl={onOpenExternalUrl}
          onStatusMessage={onStatusMessage}
          onClose={() => setCloudOpen(false)}
        />
      ) : null}

      {!compact && liveDataOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Live PureSheets data"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(12,12,14,0.34)',
            display: 'flex',
            justifyContent: 'flex-end',
            zIndex: 60,
          }}
          onClick={() => setLiveDataOpen(false)}
        >
          <div
            style={{
              width: 'min(420px, 95vw)',
              height: '100%',
              background: 'var(--n-sheet, #ffffff)',
              borderLeft: '1px solid var(--n-line, #c8ccd2)',
              padding: '16px',
              overflow: 'auto',
              display: 'grid',
              gap: '12px',
              alignContent: 'start',
            }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '14px' }}>Live PureSheets Data</strong>
              <ToolbarButton type="button" onClick={() => setLiveDataOpen(false)}>Close</ToolbarButton>
            </div>
            <LiveDataPanel
              lastRefreshSummary={liveRefreshSummary}
              onInsertMetric={(ds: LiveDataset, metricKey: string) => {
                const m = ds.metrics.find(item => item.key === metricKey)
                const curHtml = document.pages[selectedPage]
                if (!m || !curHtml) return
                const attr = escapeHtml(bindMetricAttr(ds.id, m.key))
                const snippet = `<section style="padding:2rem var(--gutter,1.5rem);border-top:1px solid var(--line,#e2e5e8)"><div style="max-width:var(--max,72rem);margin:0 auto"><strong data-live-bind="${attr}" style="font-size:2.2rem;display:block">${escapeHtml(m.value)}</strong><span style="opacity:0.7">${escapeHtml(m.label)}</span></div></section>`
                const nextHtml = appendSnippetToPageHtml(curHtml, snippet)
                onWritePageSource?.(selectedPage, nextHtml)
                setLiveRefreshSummary(`Bound "${m.label}" (${m.value}) onto ${selectedPage}.`)
              }}
              onInsertTable={(ds: LiveDataset) => {
                const curHtml = document.pages[selectedPage]
                if (!curHtml) return
                const attr = escapeHtml(bindTableAttr(ds.id))
                const ths = ds.table.headers.map(h => `<th>${escapeHtml(h)}</th>`).join('')
                const trs = ds.table.rows.map(r => `<tr>${r.map(c => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')
                const snippet = `<section style="padding:2rem var(--gutter,1.5rem)"><div style="max-width:var(--max,72rem);margin:0 auto"><table data-live-bind="${attr}" style="width:100%;border-collapse:collapse"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div></section>`
                const nextHtml = appendSnippetToPageHtml(curHtml, snippet)
                onWritePageSource?.(selectedPage, nextHtml)
                setLiveRefreshSummary(`Bound table (${ds.table.rows.length} rows) onto ${selectedPage}.`)
              }}
              onRefreshAll={(datasets: LiveDataset[]) => {
                let total = 0
                for (const [pagePath, curHtml] of Object.entries(document.pages)) {
                  const res = refreshHtmlLiveBindings(curHtml, datasets)
                  if (res.updatedCount > 0) {
                    total += res.updatedCount
                    onWritePageSource?.(pagePath, res.html)
                  }
                }
                setLiveRefreshSummary(
                  total > 0
                    ? `Refreshed ${total} live bound value(s) across site.`
                    : 'No live-bound KPIs or tables on this site yet — click a KPI above to bind one.',
                )
              }}
            />
          </div>
        </div>
      ) : null}

      {!compact ? (
        <WorkspaceThreadStrip
          app="puresite"
          onApplyTransform={(env: TransformEnvelope) => {
            const curHtml = document.pages[selectedPage]
            if (!curHtml) return
            const htmlBlock = transformToSiteSectionHtml(env)
            const nextHtml = appendSnippetToPageHtml(curHtml, htmlBlock)
            onWritePageSource?.(selectedPage, nextHtml)
            onStatusMessage?.(`Imported "${env.title}" from ${env.sourceApp}.`)
          }}
        />
      ) : null}

      {changesOpen && !compact ? (
        <ChangesSheet
          document={document}
          draft={draft}
          onOpenPage={page => {
            setChangesOpen(false)
            onSelectPage(page)
          }}
          onCompare={page => {
            setChangesOpen(false)
            onSelectPage(page)
            setSide('both')
          }}
          onPublish={output ? () => {
            setChangesOpen(false)
            onPublish()
          } : undefined}
          onClose={() => setChangesOpen(false)}
        />
      ) : null}

      {workOpen && !compact ? (
        <WorkList
          document={document}
          graph={graph}
          findings={findings}
          material={material}
          onUseFileInstead={onUseFileInstead}
          onBuild={found => {
            setWorkOpen(false)
            onBuildPromise(found.path, found.title, promiseBrief(document, found))
          }}
          onBuildAll={all => {
            setWorkOpen(false)
            onBuildAllPromises(
              all.map(found => ({
                path: found.path,
                title: found.title,
                brief: promiseBrief(document, found),
              })),
            )
          }}
          onOpenPage={page => {
            setWorkOpen(false)
            onSelectPage(page)
          }}
          onAddFiles={() => {
            setWorkOpen(false)
            onAddFiles()
          }}
          onClose={() => setWorkOpen(false)}
        />
      ) : null}

      {mapOpen && !compact ? (
        <SiteMapOverlay
          document={document}
          previews={previews}
          graph={graph}
          home={pages[0]?.path ?? selectedPage}
          selectedPage={selectedPage}
          publishState={page => stateOf(draft, page)}
          revisions={revisions}
          onRestoreRevision={onRestoreRevision}
          chosenPages={pageSelection}
          onChoosePage={togglePage}
          onOpenPage={page => {
            onSelectPage(page)
            setMapOpen(false)
          }}
          onOpenPromise={found => {
            setPromise(found)
            setMapOpen(false)
          }}
          onAddPage={() => {
            onAddPage()
            setMapOpen(false)
          }}
          onAdd404Page={onAdd404Page ? () => {
            onAdd404Page()
            setMapOpen(false)
          } : undefined}
          onSetGoal={onSetGoal}
          onClose={() => setMapOpen(false)}
        />
      ) : null}

      {promise && !compact ? (
        <PromiseSheet
          promise={promise}
          document={document}
          onClose={() => setPromise(null)}
          onBuild={agents ? () => {
            const chosen = promise
            setPromise(null)
            onBuildPromise(chosen.path, chosen.title, promiseBrief(document, chosen))
          } : undefined}
          onRepoint={to => {
            const chosen = promise
            setPromise(null)
            onRepointPromise(chosen.path, to)
          }}
          onUnlink={() => {
            const chosen = promise
            setPromise(null)
            onUnlinkPromise(chosen.path)
          }}
        />
      ) : null}
    </Board>
  )
}

function LocalCalledInput({
  fileName,
  alias,
  onCommit,
}: {
  fileName: string
  alias: string
  onCommit: (value: string) => void
}): React.ReactElement {
  const [draft, setDraft] = useState(alias)
  useEffect(() => {
    setDraft(alias)
  }, [alias, fileName])
  const commit = (): void => {
    if (draft.trim() !== alias) onCommit(draft)
  }
  return (
    <CalledInput
      value={draft}
      placeholder={suggestedName(fileName)}
      aria-label={`What ${fileName} is called`}
      onChange={event => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={event => {
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
    />
  )
}

function PageSeoEditor({
  html,
  page,
  onUpdate,
}: {
  html: string
  page: string
  onUpdate: (patch: Partial<PageHeadMeta>) => void
}): React.ReactElement {
  const meta = useMemo(() => readPageHead(html), [html])
  const [draft, setDraft] = useState<PageHeadMeta>(meta)
  const [urlErrors, setUrlErrors] = useState<{ ogImage?: string; favicon?: string }>({})
  useEffect(() => {
    setDraft(meta)
    setUrlErrors({})
  }, [page, meta])

  const commitField = (key: keyof PageHeadMeta): void => {
    const val = draft[key]
    if (key === 'ogImage' || key === 'favicon') {
      const trimmed = val.trim()
      if (trimmed && !isSafeUrlScheme(trimmed)) {
        setUrlErrors(cur => ({
          ...cur,
          [key]: 'Use a relative asset path (e.g. assets/social.png) or an https:// URL.',
        }))
        return
      }
      setUrlErrors(cur => ({ ...cur, [key]: undefined }))
    }
    if (val !== meta[key]) onUpdate({ [key]: val })
  }

  return (
    <SeoFields>
      <Field>
        <Label htmlFor="seo-lang">Language (lang)</Label>
        <Input
          id="seo-lang"
          value={draft.lang}
          placeholder="en"
          onChange={e => setDraft(cur => ({ ...cur, lang: e.currentTarget.value }))}
          onBlur={() => commitField('lang')}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
        />
      </Field>
      <Field>
        <Label htmlFor="seo-description">Meta description</Label>
        <Input
          id="seo-description"
          value={draft.description}
          placeholder="Summary for search results"
          onChange={e => setDraft(cur => ({ ...cur, description: e.currentTarget.value }))}
          onBlur={() => commitField('description')}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
        />
      </Field>
      <Field>
        <Label htmlFor="seo-og-title">og:title</Label>
        <Input
          id="seo-og-title"
          value={draft.ogTitle}
          placeholder="Social share title"
          onChange={e => setDraft(cur => ({ ...cur, ogTitle: e.currentTarget.value }))}
          onBlur={() => commitField('ogTitle')}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
        />
      </Field>
      <Field>
        <Label htmlFor="seo-og-description">og:description</Label>
        <Input
          id="seo-og-description"
          value={draft.ogDescription}
          placeholder="Social share description"
          onChange={e => setDraft(cur => ({ ...cur, ogDescription: e.currentTarget.value }))}
          onBlur={() => commitField('ogDescription')}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
        />
      </Field>
      <Field>
        <Label htmlFor="seo-og-image">og:image</Label>
        <Input
          id="seo-og-image"
          value={draft.ogImage}
          placeholder="assets/social.png or https://…"
          onChange={e => {
            setDraft(cur => ({ ...cur, ogImage: e.currentTarget.value }))
            setUrlErrors(cur => (cur.ogImage ? { ...cur, ogImage: undefined } : cur))
          }}
          onBlur={() => commitField('ogImage')}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
        />
        {urlErrors.ogImage ? <Hint role="alert">{urlErrors.ogImage}</Hint> : null}
      </Field>
      <Field>
        <Label htmlFor="seo-favicon">Favicon</Label>
        <Input
          id="seo-favicon"
          value={draft.favicon}
          placeholder="assets/favicon.ico"
          onChange={e => {
            setDraft(cur => ({ ...cur, favicon: e.currentTarget.value }))
            setUrlErrors(cur => (cur.favicon ? { ...cur, favicon: undefined } : cur))
          }}
          onBlur={() => commitField('favicon')}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
        />
        {urlErrors.favicon ? <Hint role="alert">{urlErrors.favicon}</Hint> : null}
      </Field>
    </SeoFields>
  )
}

/** Typed loosely on purpose: styled-components' attrs rejects data-* literals. */
const chrome = (kind: string, extra: Record<string, string> = {}): Record<string, string> => ({
  'data-chrome': kind,
  ...extra,
})

/** Touch: on a coarse pointer or a narrow window a control is at least 44px to press. Desktop keeps its density. */
const touchTarget = `
  @media (pointer: coarse), (max-width: 768px) {
    &&& { min-height: 44px; height: auto; }
  }
`

/** Below 768px the board stacks: page list, then the page, then the inspector, one column at full width. */
const NARROW = '(max-width: 768px)'

const PagesStripHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`

const PageTreeList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`

const PageTreeRow = styled.div<{ $active: boolean }>`
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border: 1px solid ${({ $active }) => ($active ? 'var(--p-text, #b3546c)' : 'var(--pure-chrome-line)')};
  border-radius: 3px;
  background: ${({ $active }) => ($active ? 'var(--p-chosen, #f6e7eb)' : 'var(--pure-chrome-surface)')};
`

const PageTreeBtn = styled.button`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 2px 4px;
  border: 0;
  background: transparent;
  color: var(--n-ink, #14171a);
  text-align: left;
  cursor: pointer;
  font: inherit;
  ${touchTarget}
`

const PageTreeTitle = styled.span`
  font-size: 12.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const PageTreePath = styled.span`
  font-family: var(--platform-typography-font-family-mono, monospace);
  font-size: 10.5px;
  color: var(--n-faint, #666c75);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const PageTreeOps = styled.div`
  display: inline-flex;
  gap: 2px;
  flex: none;
`

const MiniIconBtn = styled.button`
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px solid var(--n-line, #c8ccd2);
  border-radius: 3px;
  background: var(--n-sheet, #ffffff);
  color: var(--n-ink, #14171a);
  font-size: 11px;
  cursor: pointer;
  &:disabled {
    opacity: 0.35;
    cursor: default;
  }
  @media (pointer: coarse), (max-width: 768px) {
    &&& { width: 44px; height: 44px; }
  }
`

/** Site map on the left, the page in the middle, the inspector on the right: two platform sidebars. */
const Board = styled.div<{ $strip: boolean }>`
  display: grid;
  /* With no page column, the page itself gets that width back. */
  grid-template-columns: ${({ $strip }) =>
    $strip ? 'auto minmax(0, 1fr) auto' : 'minmax(0, 1fr) auto'};
  height: 100%;
  min-height: 0;
  min-width: 0;

  > * {
    min-width: 0;
  }

  /* One column on a phone: the board scrolls, the page keeps a full-width stage of its own. */
  @media ${NARROW} {
    grid-template-columns: minmax(0, 1fr);
    grid-auto-rows: auto;
    align-content: start;
    overflow-x: hidden;
    overflow-y: auto;
  }
`

/** The page list and the inspector: side columns on a desk, full-width bands when stacked. */
const narrowSidebar = `
  @media ${NARROW} {
    &&& {
      width: auto;
      min-width: 0;
      max-width: none;
      max-height: 45vh;
      overflow-y: auto;
    }
  }
`

const Strip = styled.aside.attrs(chrome('sidebar'))`
  gap: 12px;
  padding: 12px var(--pure-chrome-inset) 16px;
  min-width: 0;
  ${narrowSidebar}
`

const Tabs = styled.div`
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px;
`

/** A 28px toolbar control; data-active marks the open tab. */
const Tab = styled.button.attrs(chrome('toolbar-control'))`
  ${touchTarget}
`








const CardName = styled.span`
  font-size: var(--pure-chrome-ui-size);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`


const Scope = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`



const DataCard = styled.div`
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 11px 12px;
  border: 1px solid var(--pure-chrome-line);
  border-radius: 0;
  background: var(--pure-chrome-surface);
`

const FieldList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`

const FieldLine = styled.span`
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: var(--pure-chrome-ui-size);
`

const FieldType = styled.span.attrs(chrome('meta'))``

const Files = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
`

/** One file per platform list row; the sidebar already insets it. */
const FileRow = styled.div.attrs(chrome('list-row'))`
  && {
    gap: 10px;
    padding: 6px 0;
  }
`

const FileThumb = styled.img`
  width: 56px;
  height: 40px;
  object-fit: contain;
  border: 1px solid var(--pure-chrome-line);
  border-radius: 0;
  background: var(--pure-chrome-well);
`

const FileKind = styled.span.attrs(chrome('meta'))`
  width: 56px;
  height: 40px;
  display: grid;
  place-items: center;
  border: 1px solid var(--pure-chrome-line);
  border-radius: 0;
`

const FileBody = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
`

const CalledRow = styled.div`
  display: flex;
  align-items: baseline;
  gap: 8px;
`
const CalledInput = styled.input.attrs(chrome('field'))`
  flex: 1;
  min-width: 0;
  font: inherit;
  font-size: var(--platform-typography-font-size-sm);
  font-weight: var(--platform-typography-font-weight-bold);
  padding: 3px 6px;
  border-radius: var(--pure-chrome-radius, 3px);
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  &:hover,
  &:focus {
    border-color: var(--pure-chrome-line);
    background: var(--pure-chrome-well);
  }
`
const FileUse = styled.span.attrs(chrome('meta'))`
  white-space: nowrap;
`
const FileName = styled.span`
  font-size: var(--pure-chrome-ui-size);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

/** The toolbar runs edge to edge; the stage and its feet keep the 20px desk margin. */
const Middle = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  padding-bottom: 16px;

  > * {
    margin: 0 20px;
  }
  > [data-chrome='toolbar'] {
    margin: 0;
  }

  /* Stacked on a phone: the page takes the full width and a stage tall enough to read it. */
  @media ${NARROW} {
    min-height: 78vh;
    > * {
      margin: 0 8px;
    }
  }
`

/** The one bar above the page: the platform's 36px editor toolbar. */
/** A straight, full-width bar with a hairline under it: no rounded pill around the tools. */
const Head = styled.div.attrs(chrome('toolbar'))`
  && {
    margin: 0;
    border: 0;
    border-bottom: 1px solid var(--pure-chrome-line);
    border-radius: 0;
    padding: 0 12px;
  }
  gap: 8px;
  min-width: 0;

  /* A narrow window wraps the tools onto more lines rather than clipping them. */
  @media ${NARROW} {
    &&& {
      flex-wrap: wrap;
      height: auto;
      min-height: 36px;
      padding: 4px 8px;
      row-gap: 4px;
      overflow: visible;
    }
  }
`

/** Every toolbar action is a raised plain button with its word. */
const ToolbarButton = styled.button.attrs(chrome('toolbar-control'))`
  && { ${quiet} height: 26px; padding: 0 9px; font-family: inherit; font-weight: 500; }
  ${touchTarget}
`

/** The audit score in its toolbar button: fixed-width tabular digits, so the toolbar never shifts as it moves. */
const ToolbarScore = styled.span`
  display: inline-block;
  min-width: 3ch;
  margin-left: -2px;
  text-align: left;
  font-variant-numeric: tabular-nums;
`

/** A hairline between the toolbar's status and its actions. */
const Sep = styled.span`
  width: 1px;
  height: 18px;
  margin: 0 4px;
  background: var(--pure-chrome-line);
`

const Sizes = styled.div`
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
`

const SizeButton = styled.button<{ $on: boolean }>`
  height: var(--pure-chrome-control-height);
  padding: 0 10px;
  border: 1px solid ${props => (props.$on ? 'transparent' : 'var(--pure-chrome-line)')};
  border-radius: var(--pure-chrome-radius, 3px);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  /* The chosen width is selected, not an action: the shared selected look, words ink. */
  background: ${props => (props.$on ? 'var(--p-chosen)' : 'transparent')};
  box-shadow: ${props => (props.$on ? 'var(--p-chosen-edge)' : 'none')};
  color: var(--platform-colors-text);
  font-weight: ${props => (props.$on ? 600 : 400)};
  ${touchTarget}
`

/** The grey margin around the design, so its edge and the stage both read. */
const STAGE_INSET = 14

const Stage = styled.div`
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  justify-content: center;
  padding: ${STAGE_INSET}px;
  border-radius: 0;
  background: var(--site-stage, var(--pure-chrome-well));
  min-width: 0;

  @media ${NARROW} {
    padding: 6px;
  }
`

const StagePage = styled.div`
  /* The ask that appears beside a selection is positioned against this, so
     the coordinates the frame reports land where the element actually is. */
  position: relative;
  flex: none;
  border-radius: 0;

  background: #ffffff;
  align-self: flex-start;
  /* A fine edge: a light design would otherwise melt into the stage around it. */
  box-shadow: 0 0 0 1px var(--pure-chrome-line), 0 8px 24px rgb(0 0 0 / 0.06);
`

/** Compact only: a page with nothing on it says so, on the page, rather than looking broken. */
const BlankPage = styled.p`
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  margin: 0;
  color: var(--platform-colors-text-secondary);
  font-family: var(--platform-typography-font-family-content);
  font-size: var(--pure-chrome-reading-size, 16px);
  pointer-events: none;
`

const Foot = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
`

const StatusFoot = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
`

/** The page's inspector: the platform's right sidebar. */
const Rail = styled.aside.attrs(chrome('sidebar', { 'data-side': 'right' }))`
  gap: 12px;
  padding: 12px var(--pure-chrome-inset) 16px;
  min-width: 0;
  ${narrowSidebar}
`

const RailHead = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`

const Field = styled.div`
  display: flex;
  flex-direction: column;
  gap: 5px;
`

const Label = styled.label`
  color: var(--pure-chrome-soft);
`

const Input = styled.input.attrs(chrome('field'))``

const Ops = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
`

const SectionLabel = styled.div.attrs(chrome('section-label'))`
  && {
    padding: 10px 0 0;
    border-top: 1px solid var(--pure-chrome-line);
  }
`

const Picked = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`

const Findings = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`

const Finding = styled.div<{ $error: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: var(--pure-chrome-radius);
  font-size: var(--pure-chrome-ui-size);
  line-height: 1.45;
  /* A notice: white, with a full hairline in its status colour (red has failed, amber needs you), words in ink. */
  border: 1px solid
    ${props => (props.$error ? 'var(--p-failed-text, var(--platform-colors-danger))' : 'var(--b-amber, var(--platform-colors-warning))')};
  background: var(--n-sheet, var(--platform-colors-surface));
  color: var(--n-soft, var(--pure-chrome-soft));

  strong {
    font-weight: 600;
    color: ${props => (props.$error ? 'var(--p-failed-text, var(--platform-colors-danger))' : 'var(--n-ink, var(--platform-colors-text))')};
  }
`

const FileDrawer = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`

const Disclosure = styled.button`
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;

  &:disabled {
    cursor: default;
  }
`

const Caret = styled.span<{ $open: boolean }>`
  font-size: 9px;
  line-height: 1;
  color: var(--pure-chrome-muted);
  transform: rotate(${props => (props.$open ? '90deg' : '0deg')});
  transition: transform 120ms ease;

  ${Disclosure}:disabled & {
    opacity: 0;
  }
`

const AssetRow = styled.div`
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 2px;
`

const AssetChip = styled.button`
  flex: none;
  width: 66px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  text-align: left;
`

const AssetThumb = styled.img`
  width: 66px;
  height: 40px;
  object-fit: contain;
  border: 1px solid var(--pure-chrome-line);
  border-radius: 0;
  background: var(--pure-chrome-well);
`

const AssetKind = styled.span.attrs(chrome('meta'))`
  width: 66px;
  height: 40px;
  display: grid;
  place-items: center;
  border: 1px solid var(--pure-chrome-line);
  border-radius: 0;
`

const AssetName = styled.span.attrs(chrome('meta'))`
  overflow: hidden;
  text-overflow: ellipsis;
`

const AskBox = styled.div`
  display: flex;
  flex-direction: column;
  border: 1px solid var(--pure-chrome-line);
  border-radius: var(--pure-chrome-radius);
  background: var(--pure-chrome-surface);
`

const AskInput = styled.textarea`
  min-height: 40px;
  resize: vertical;
  padding: 10px 12px 4px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--platform-colors-text);
  font: inherit;
  font-size: 12px;
  outline: none;
`

const AskBoxFoot = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px 8px 12px;
`

const AskHint = styled.span.attrs(chrome('meta'))`
  line-height: 1.4;
  white-space: normal;
`

const Kbd = styled.span`
  font-family: var(--platform-typography-font-family-mono);
  font-size: 10px;
  padding: 2px 5px;
  border: 1px solid var(--pure-chrome-line);
  border-radius: 0;
  color: var(--pure-chrome-muted);
`

const SendButton = styled.button`
  flex: none;
  width: var(--pure-chrome-control-height);
  height: var(--pure-chrome-control-height);
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: var(--pure-chrome-radius, 3px);
  background: ${APP_ACCENT};
  color: var(--pure-chrome-on-accent);
  cursor: pointer;

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
  @media (pointer: coarse), (max-width: 768px) {
    &&& { width: 44px; height: 44px; }
  }
`

const Hint = styled.span`
  font-size: var(--pure-chrome-ui-size);
  color: var(--pure-chrome-soft);
  line-height: 1.5;
`

/** Same face as the status beside it, so their baselines share one line; tabular figures keep the numbers even. */
const Meta = styled.div.attrs(chrome('meta'))`
  && { font-family: inherit; font-variant-numeric: tabular-nums; }
`
/**
 * Which of the two sites you are looking at.
 *
 * Amber says work nobody else can see; grey says this is what readers have.
 * One rule, one place, so the answer is never a guess.
 */
const Sides = styled.div`
  display: flex;
  gap: 2px;
`
const SideButton = styled.button`
  font: inherit;
  font-size: var(--platform-typography-font-size-xs);
  height: 24px;
  padding: 0 10px;
  border-radius: var(--pure-chrome-radius, 3px);
  border: 0;
  background: none;
  color: var(--pure-chrome-muted);
  cursor: pointer;
  &:hover { background: var(--n-hover, var(--pure-chrome-hover)); color: var(--platform-colors-text); }
  /* The open one takes the shared selected look: a plain ground and a hairline in the app's colour, words ink. */
  &[aria-pressed='true'] {
    background: var(--p-chosen);
    box-shadow: var(--p-chosen-edge);
    color: var(--platform-colors-text);
    font-weight: var(--platform-typography-font-weight-bold);
  }
  ${touchTarget}
`
/** Which side of the comparison a frame is. */
const SideLabel = styled.div<{ $live?: boolean }>`
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 2px;
  font-size: var(--platform-typography-font-size-xs);
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: ${({ $live }) => ($live ? 'var(--pure-chrome-muted)' : 'var(--pure-attention-text)')};
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 1px;
    background: ${({ $live }) =>
      $live ? 'var(--pure-chrome-muted)' : 'var(--pure-attention-text)'};
  }
`
const Waiting = styled.div`
  display: grid;
  place-items: center;
  padding: 24px;
  text-align: center;
  border-radius: var(--pure-chrome-radius, 3px);
  background: var(--pure-chrome-well);
  color: var(--pure-chrome-muted);
  font-size: var(--platform-typography-font-size-sm);
`
/* Status in the toolbar is quiet: one height, no pill or box; colour only on the dot. */
const quietStatus = `
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: var(--pure-chrome-control-height);
  padding: 0 8px;
  border: 0;
  border-radius: var(--pure-chrome-radius, 3px);
  background: transparent;
  font: inherit;
  font-size: var(--pure-chrome-meta-size);
  white-space: nowrap;
  cursor: pointer;
  &:hover { background: var(--pure-chrome-hover); }
  ${touchTarget}
`
const DraftChip = styled.button.attrs(chrome('meta'))<{ $live: boolean }>`
  && { ${quietStatus} }
  && { color: ${({ $live }) => ($live ? 'var(--pure-chrome-muted)' : 'var(--platform-colors-text)')}; }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 1px;
    background: ${({ $live }) => ($live ? 'var(--pure-chrome-muted)' : 'var(--pure-attention-text)')};
  }
`
/** The brand the site is in; opens the brand sheet. */
const BrandChip = styled.button.attrs(chrome('meta'))`
  && { ${quietStatus} color: var(--platform-colors-text); }
`
/** How many pages the writing promises that nobody has built. */
const PromisedChip = styled.button.attrs(chrome('meta'))`
  && { ${quietStatus} color: var(--platform-colors-text); }
  &&::before { content: ''; width: 7px; height: 7px; border-radius: 1px; background: var(--pure-attention-text); }
`

const Mono = styled.div.attrs(chrome('meta'))`
  white-space: normal;
`

const Faint = styled.span.attrs(chrome('meta'))``

const DescriptionInput = styled.input.attrs(chrome('field'))`
  width: 100%;
`

const RoleSelect = styled.select<{ $set: boolean }>`
  width: 100%;
  height: var(--pure-chrome-control-height);
  padding: 0 8px;
  border: 1px solid
    ${props =>
      props.$set ? 'var(--pure-chrome-accent)' : 'var(--pure-chrome-line)'};
  border-radius: var(--pure-chrome-radius, 3px);
  background: var(--pure-chrome-surface);
  color: ${props =>
    props.$set ? 'var(--pure-chrome-accent)' : 'var(--pure-chrome-soft)'};
  font: inherit;
  font-size: 12px;
`

/** A 28px outlined button on the platform radius, wherever it sits. */
/** A raised plain button with a word: the look every app shares. */
const GhostButton = styled.button`
  ${quiet}
  font-family: inherit;
  font-weight: 500;
  ${touchTarget}
`

const ScopeButton = styled(GhostButton)`
  padding: 0 10px;

  &:disabled {
    opacity: 0.45;
    cursor: default;
  }
`

const DangerButton = styled(ScopeButton)`
  color: var(--platform-colors-danger);
`

/** On while picking: pressed in and grey, like any tool that is on. */
const PickToggle = styled(GhostButton)<{ $on: boolean }>`
  && {
    background: ${props => (props.$on ? 'var(--n-selected)' : 'var(--n-sheet)')};
    box-shadow: ${props => (props.$on ? 'inset 0 1px 2px rgb(0 0 0 / 0.16)' : '0 1px 1px rgb(0 0 0 / 0.08)')};
  }
`

/** The toolbar's one primary control: the accent's third and last appearance. */
const PrimaryButton = styled.button`
  ${quiet}
  ${primaryLook}
  padding: 0 14px;
  font-family: inherit;
  ${touchTarget}
`

/** Says how honest the preview is, quietly; red only when it failed. */
const Badge = styled.button.attrs(chrome('toolbar-select'))<{
  $state: 'verified' | 'checking' | 'failed'
}>`
  && {
    ${quietStatus}
    color: ${props =>
      props.$state === 'failed'
        ? 'var(--platform-colors-danger)'
        : props.$state === 'checking'
          ? 'var(--pure-chrome-soft)'
          : 'var(--platform-colors-text)'};
    cursor: ${props => (props.$state === 'checking' ? 'pointer' : 'default')};
    white-space: nowrap;
  }
`

const StatusAction = styled.button`
  margin-left: auto;
  padding: 2px 10px;
  border: 1px solid var(--pure-chrome-line);
  border-radius: 0;
  background: var(--pure-chrome-surface);
  color: var(--platform-colors-text);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  ${touchTarget}
`

const HistoryRows = styled.div`
  display: flex;
  flex-direction: column;
  border: 1px solid var(--pure-chrome-line);
  border-radius: var(--pure-chrome-radius);
  overflow: hidden;
`

/** One version per platform list row. */
const HistoryRow = styled.div.attrs(chrome('list-row'))`
  && {
    gap: 8px;
    padding: 0 10px;
  }
  &:last-child {
    border-bottom: 0;
  }
`

const CompareGrid = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: center;
  gap: 16px;
  min-width: 0;
  max-width: 100%;
`

const CompareColumn = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`

const SourceDrawer = styled.section`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--pure-chrome-line);
  border-radius: var(--pure-chrome-radius, 3px);
  background: var(--pure-chrome-surface);
`

const SourceHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
`

const SourceEditor = styled.textarea`
  min-height: 180px;
  max-height: 320px;
  resize: vertical;
  padding: 10px 12px;
  border: 1px solid var(--pure-chrome-line);
  border-radius: var(--pure-chrome-radius, 3px);
  background: var(--pure-chrome-well);
  color: var(--platform-colors-text);
  font-family: var(--platform-typography-font-family-mono, monospace);
  font-size: 12px;
  line-height: 1.5;
  tab-size: 2;
`

const SeoFields = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--pure-chrome-line);
  border-radius: var(--pure-chrome-radius, 3px);
  background: var(--pure-chrome-well);
`

const HistoryLabel = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`
