/**
 * Local Markdown / JSON Collections CMS Drawer for PureSite.
 *
 * Pre-seeded with Blog, Docs, and Catalog starter templates + custom typed
 * collection creation (`text`, `markdown`, `number`, `date`, `url`, `boolean`, `tags`),
 * live Markdown frontmatter + body editing, JSON import/export, sanitized HTML
 * page template binding (`cards`, `list`, `detail`), and static `rss.xml` /
 * `sitemap.xml` preview & export.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { styled } from 'styled-components'
import { MenuSelect } from './MenuSelect'
import {
  addCmsField,
  CMS_FIELD_TYPES,
  createBlankCmsItem,
  createCmsCollectionFromTemplate,
  createCustomCmsCollection,
  deleteCmsItem,
  exportCollectionJson,
  generateCmsSitemapXml,
  generateRssXml,
  importCollectionJson,
  itemToMarkdownDocument,
  parseMarkdownDocument,
  previewCollectionDetailPageConflicts,
  removeCmsField,
  renderCollectionSectionHtml,
  renderSafeMarkdown,
  slugifyCmsKey,
  upsertCmsItem,
  validateCmsCollection,
  type CmsCollection,
  type CmsFieldType,
  type CmsItem,
  type CmsLayoutMode,
} from '../lib/cmsCollections'
import type { SiteDocument, SitePage } from '../lib/siteDocument'
import { primaryLook, quiet, selectedRow } from '../ui/look'

type CmsTab = 'items' | 'schema' | 'bind' | 'io' | 'feeds'
type ItemEditorMode = 'fields' | 'frontmatter'

function downloadTextFile(filename: string, content: string, mime: string): void {
  if (typeof window === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return
  const blob = new Blob([content], { type: mime })
  const href = URL.createObjectURL(blob)
  const link = window.document.createElement('a')
  link.href = href
  link.download = filename
  window.document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(href), 500)
}

const TAB_LABEL: Record<CmsTab, string> = {
  items: 'Items',
  schema: 'Schema',
  bind: 'Bind to Page',
  io: 'Import / Export',
  feeds: 'RSS & Sitemap',
}

const LAYOUT_OPTIONS = [
  { value: 'cards', label: 'Cards grid', hint: 'Responsive auto-fit' },
  { value: 'list', label: 'Editorial list', hint: 'One column, dated rows' },
  { value: 'detail', label: 'Single item detail', hint: 'One entry, full body' },
] as const

/**
 * A label that swaps (e.g. "Copy JSON" → "Copied JSON") without changing the button's width:
 * both words share one grid cell, the idle one is hidden, so the row never jumps.
 */
function StableLabel({ show, idle, done }: { show: boolean; idle: string; done: string }) {
  return (
    <Stack>
      <span aria-hidden={show} style={{ visibility: show ? 'hidden' : 'visible' }}>{idle}</span>
      <span aria-hidden={!show} style={{ visibility: show ? 'visible' : 'hidden' }}>{done}</span>
    </Stack>
  )
}

function PlusGlyph() {
  return (
    <svg aria-hidden viewBox="0 0 12 12" width="12" height="12">
      <path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="1.5" fill="none" />
    </svg>
  )
}

export function CollectionsCmsDrawer({
  open,
  document,
  pages,
  selectedPage,
  collections,
  onSaveCollections,
  onBindCollectionToPage,
  onGenerateDetailPages,
  onClose,
}: {
  open: boolean
  document: SiteDocument
  pages: SitePage[]
  selectedPage: string
  collections: CmsCollection[]
  onSaveCollections: (next: CmsCollection[], notice?: string) => void
  onBindCollectionToPage: (
    collection: CmsCollection,
    options: { page: string; layout: CmsLayoutMode; itemSlug?: string; linkToDetailPages: boolean },
  ) => void
  onGenerateDetailPages: (collection: CmsCollection, options?: { overwrite?: boolean }) => void
  onClose: () => void
}): React.ReactElement | null {
  const [activeCollectionId, setActiveCollectionId] = useState<string>(collections[0]?.id ?? '')
  const [activeTab, setActiveTab] = useState<CmsTab>('items')
  const [selectedItemId, setSelectedItemId] = useState<string>('')
  const [editorMode, setEditorMode] = useState<ItemEditorMode>('fields')
  const [frontmatterDraft, setFrontmatterDraft] = useState('')
  const [confirmDeleteItemId, setConfirmDeleteItemId] = useState<string | null>(null)
  const [confirmDeleteColId, setConfirmDeleteColId] = useState<string | null>(null)

  // New collection composer
  const [creatingCol, setCreatingCol] = useState(false)
  const [newColName, setNewColName] = useState('')
  const [newColDesc, setNewColDesc] = useState('')

  // New field composer
  const [newFieldLabel, setNewFieldLabel] = useState('')
  const [newFieldType, setNewFieldType] = useState<CmsFieldType>('text')
  const [newFieldRequired, setNewFieldRequired] = useState(false)

  // Bind to page controls
  const [bindPage, setBindPage] = useState(selectedPage)
  const [bindLayout, setBindLayout] = useState<CmsLayoutMode>('cards')
  const [bindItemSlug, setBindItemSlug] = useState('')
  const [bindLinkDetails, setBindLinkDetails] = useState(false)
  const [confirmOverwriteDetails, setConfirmOverwriteDetails] = useState(false)

  // Import / Export controls
  const [jsonInput, setJsonInput] = useState('')
  const [mdImportInput, setMdImportInput] = useState('')
  const [ioNotice, setIoNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [feedTab, setFeedTab] = useState<'rss' | 'sitemap'>('rss')

  const paneRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setBindPage(selectedPage)
  }, [selectedPage])

  // Each tab opens at its top, so switching never lands mid-way down another view.
  useEffect(() => {
    paneRef.current?.scrollTo?.({ top: 0 })
  }, [activeTab, activeCollectionId])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent): void => {
      // An open menu owns Escape: it closes itself, not the drawer.
      const target = event.target as Element | null
      if (target?.closest?.('[data-menu-open]')) return
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose])

  const activeCollection = useMemo(
    () => collections.find(c => c.id === activeCollectionId) ?? collections[0] ?? null,
    [collections, activeCollectionId],
  )

  useEffect(() => {
    if (activeCollection && activeCollection.id !== activeCollectionId) {
      setActiveCollectionId(activeCollection.id)
    }
  }, [activeCollection, activeCollectionId])

  const activeItem = useMemo(
    () =>
      activeCollection?.items.find(i => i.id === selectedItemId) ??
      activeCollection?.items[0] ??
      null,
    [activeCollection, selectedItemId],
  )

  useEffect(() => {
    if (activeCollection && activeItem) {
      setSelectedItemId(activeItem.id)
      setFrontmatterDraft(itemToMarkdownDocument(activeCollection, activeItem))
    } else {
      setFrontmatterDraft('')
    }
  }, [activeCollection?.id, activeItem?.id])

  useEffect(() => {
    if (activeCollection?.items.length && !activeCollection.items.some(i => i.slug === bindItemSlug)) {
      setBindItemSlug(activeCollection.items[0]!.slug)
    }
  }, [activeCollection, bindItemSlug])

  const validationIssues = useMemo(
    () => (activeCollection ? validateCmsCollection(activeCollection) : []),
    [activeCollection],
  )

  const baseUrl =
    document.manifest.published?.url?.replace(/\/+$/, '') || 'https://yoursite.purecloud.app'

  const rssXml = useMemo(
    () => generateRssXml(document, collections, baseUrl),
    [document, collections, baseUrl],
  )

  const sitemapXml = useMemo(
    () => generateCmsSitemapXml(document, collections, baseUrl),
    [document, collections, baseUrl],
  )

  const bindPreviewHtml = useMemo(() => {
    if (!activeCollection) return ''
    return renderCollectionSectionHtml(activeCollection, {
      layout: bindLayout,
      itemSlug: bindItemSlug || activeCollection.items[0]?.slug,
      linkToDetailPages: bindLinkDetails,
    })
  }, [activeCollection, bindLayout, bindItemSlug, bindLinkDetails])

  if (!open) return null

  const updateActiveCollection = (updated: CmsCollection, notice?: string) => {
    const next = collections.map(c => (c.id === updated.id ? updated : c))
    onSaveCollections(next, notice)
  }

  const updateActiveItem = (patch: Partial<CmsItem>) => {
    if (!activeCollection || !activeItem) return
    const nextItem: CmsItem = { ...activeItem, ...patch }
    const nextCol = upsertCmsItem(activeCollection, nextItem)
    updateActiveCollection(nextCol)
    setFrontmatterDraft(itemToMarkdownDocument(nextCol, nextItem))
  }

  const updateItemField = (key: string, value: string | number | boolean | string[]) => {
    if (!activeCollection || !activeItem) return
    const nextItem: CmsItem = {
      ...activeItem,
      fields: {
        ...activeItem.fields,
        [key]: value,
      },
    }
    const nextCol = upsertCmsItem(activeCollection, nextItem)
    updateActiveCollection(nextCol)
    setFrontmatterDraft(itemToMarkdownDocument(nextCol, nextItem))
  }

  const copyText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {})
    setCopiedKey(key)
    window.setTimeout(() => setCopiedKey(cur => (cur === key ? null : cur)), 1600)
  }

  const handleAddTemplate = (kind: 'blog' | 'docs' | 'catalog') => {
    const tpl = createCmsCollectionFromTemplate(kind)
    let slug = tpl.slug
    let n = 2
    while (collections.some(c => c.slug === slug)) {
      slug = `${tpl.slug}-${n++}`
    }
    const seeded: CmsCollection = {
      ...tpl,
      id: `col-${slug}-${Date.now().toString(36)}`,
      slug,
      name: slug === tpl.slug ? tpl.name : `${tpl.name} ${n - 1}`,
    }
    onSaveCollections([...collections, seeded], `Created ${seeded.name} collection from template.`)
    setActiveCollectionId(seeded.id)
    setCreatingCol(false)
  }

  const handleCreateCustom = () => {
    if (!newColName.trim()) return
    const created = createCustomCmsCollection({
      name: newColName,
      description: newColDesc,
      fields: [
        { key: 'author', label: 'Author', type: 'text' },
        { key: 'tags', label: 'Tags', type: 'tags' },
        { key: 'featured', label: 'Featured', type: 'boolean' },
      ],
    })
    let slug = created.slug
    let n = 2
    while (collections.some(c => c.slug === slug)) {
      slug = `${created.slug}-${n++}`
    }
    const finalCol = { ...created, slug }
    onSaveCollections([...collections, finalCol], `Created custom collection "${finalCol.name}".`)
    setActiveCollectionId(finalCol.id)
    setNewColName('')
    setNewColDesc('')
    setCreatingCol(false)
    setActiveTab('schema')
  }

  return (
    <Scrim onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <Drawer
        role="dialog"
        aria-modal="true"
        aria-label="Local Collections CMS"
        data-testid="collections-cms-drawer"
        data-site-overlay=""
      >
        <Header>
          <HeaderLeft>
            <Kicker>Local Markdown / JSON CMS</Kicker>
            <Title>Collections</Title>
          </HeaderLeft>
          <HeaderActions>
            <Btn
              type="button"
              aria-expanded={creatingCol}
              data-active={creatingCol ? '' : undefined}
              onClick={() => setCreatingCol(v => !v)}
            >
              {creatingCol ? null : <PlusGlyph />}
              <StableLabel show={creatingCol} idle="New collection" done="Cancel new" />
            </Btn>
            <Btn type="button" onClick={onClose}>Close</Btn>
          </HeaderActions>
        </Header>

        {creatingCol ? (
          <ComposerBar>
            <ComposerRow>
              <SmallLabel>Starter template</SmallLabel>
              <Btn type="button" onClick={() => handleAddTemplate('blog')}><PlusGlyph />Blog</Btn>
              <Btn type="button" onClick={() => handleAddTemplate('docs')}><PlusGlyph />Docs</Btn>
              <Btn type="button" onClick={() => handleAddTemplate('catalog')}><PlusGlyph />Catalog</Btn>
            </ComposerRow>
            <ComposerRow>
              <Input
                value={newColName}
                placeholder="Custom collection name (e.g. Case Studies)"
                aria-label="Custom collection name"
                onChange={e => setNewColName(e.currentTarget.value)}
              />
              <Input
                value={newColDesc}
                placeholder="Short description"
                aria-label="Custom collection description"
                onChange={e => setNewColDesc(e.currentTarget.value)}
              />
              <PrimaryBtn type="button" disabled={!newColName.trim()} onClick={handleCreateCustom}>
                Create custom
              </PrimaryBtn>
            </ComposerRow>
          </ComposerBar>
        ) : null}

        <Shell>
          <ColRail aria-label="Collections list">
            <RailHead>
              Collections <Count>{collections.length}</Count>
            </RailHead>
            {collections.map(col => {
              const active = col.id === activeCollection?.id
              return (
                <ColRow key={col.id} $active={active}>
                  <ColRowBtn
                    type="button"
                    title={col.description || col.name}
                    aria-current={active ? 'true' : undefined}
                    onClick={() => {
                      setActiveCollectionId(col.id)
                      setConfirmDeleteColId(null)
                    }}
                  >
                    <ColName>{col.name}</ColName>
                    <ColMeta>
                      /{col.slug} · {col.items.length} item{col.items.length === 1 ? '' : 's'}
                    </ColMeta>
                  </ColRowBtn>
                </ColRow>
              )
            })}
          </ColRail>

          <Main>
            <TabBar role="tablist" aria-label="Collections CMS views">
              {(
                [
                  ['items', activeCollection?.items.length ?? 0],
                  ['schema', activeCollection?.fields.length ?? 0],
                  ['bind', null],
                  ['io', null],
                  ['feeds', null],
                ] as const
              ).map(([id, count]) => (
                <TabBtn
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === id}
                  $active={activeTab === id}
                  onClick={() => setActiveTab(id)}
                >
                  {TAB_LABEL[id]}
                  {count !== null ? <Count>{count}</Count> : null}
                  {id === 'schema' && validationIssues.length > 0 ? (
                    <IssueDot role="img" aria-label={`${validationIssues.length} schema issue${validationIssues.length === 1 ? '' : 's'}`} />
                  ) : null}
                </TabBtn>
              ))}
            </TabBar>

            {activeCollection ? (
              <PaneBody ref={paneRef}>
                {activeTab !== 'schema' && validationIssues.length > 0 ? (
                  <IssueBanner role="status">
                    <span>
                      <strong>
                        {validationIssues.length} schema issue{validationIssues.length === 1 ? '' : 's'}
                      </strong>{' '}
                      in {activeCollection.name} — {validationIssues[0]!.message}
                    </span>
                    <Btn type="button" onClick={() => setActiveTab('schema')}>
                      Review in Schema
                    </Btn>
                  </IssueBanner>
                ) : null}
                {activeTab === 'items' ? (
                  <ItemsSplit>
                    <ItemListCol>
                      <ListTop>
                        <SmallLabel>{activeCollection.name} entries</SmallLabel>
                        <PrimaryBtn
                          type="button"
                          onClick={() => {
                            const created = createBlankCmsItem(
                              activeCollection,
                              `New ${activeCollection.name} Entry`,
                            )
                            const nextCol = upsertCmsItem(activeCollection, created)
                            updateActiveCollection(nextCol, `Added "${created.title}".`)
                            setSelectedItemId(created.id)
                            setFrontmatterDraft(itemToMarkdownDocument(nextCol, created))
                          }}
                        >
                          <PlusGlyph />
                          New item
                        </PrimaryBtn>
                      </ListTop>
                      <ItemList>
                        {activeCollection.items.map(item => (
                          <ItemRowBtn
                            key={item.id}
                            type="button"
                            $active={item.id === activeItem?.id}
                            aria-current={item.id === activeItem?.id ? 'true' : undefined}
                            onClick={() => {
                              setSelectedItemId(item.id)
                              setConfirmDeleteItemId(null)
                            }}
                          >
                            <ItemRowTitle>{item.title}</ItemRowTitle>
                            <ItemRowSub>
                              {item.publishedAt} · /{item.slug}
                            </ItemRowSub>
                          </ItemRowBtn>
                        ))}
                        {!activeCollection.items.length ? (
                          <EmptyBlock>
                            <EmptyHint>No entries yet.</EmptyHint>
                            <Btn type="button" onClick={() => setActiveTab('io')}>
                              Import JSON or Markdown
                            </Btn>
                          </EmptyBlock>
                        ) : null}
                      </ItemList>
                    </ItemListCol>

                    <ItemEditorCol>
                      {activeItem ? (
                        <>
                          <EditorTop>
                            <ModeToggle role="group" aria-label="Item editing mode">
                              <ModeBtn
                                type="button"
                                aria-pressed={editorMode === 'fields'}
                                $active={editorMode === 'fields'}
                                onClick={() => setEditorMode('fields')}
                              >
                                Fields + Markdown
                              </ModeBtn>
                              <ModeBtn
                                type="button"
                                aria-pressed={editorMode === 'frontmatter'}
                                $active={editorMode === 'frontmatter'}
                                onClick={() => {
                                  setFrontmatterDraft(
                                    itemToMarkdownDocument(activeCollection, activeItem),
                                  )
                                  setEditorMode('frontmatter')
                                }}
                              >
                                Frontmatter (.md)
                              </ModeBtn>
                            </ModeToggle>
                            {confirmDeleteItemId === activeItem.id ? (
                              <InlineGroup>
                                <DangerBtn
                                  type="button"
                                  onClick={() => {
                                    const nextCol = deleteCmsItem(activeCollection, activeItem.id)
                                    updateActiveCollection(nextCol, `Deleted "${activeItem.title}".`)
                                    setConfirmDeleteItemId(null)
                                  }}
                                >
                                  Confirm delete
                                </DangerBtn>
                                <Btn type="button" onClick={() => setConfirmDeleteItemId(null)}>
                                  Cancel
                                </Btn>
                              </InlineGroup>
                            ) : (
                              <DangerBtn
                                type="button"
                                onClick={() => setConfirmDeleteItemId(activeItem.id)}
                              >
                                Delete item
                              </DangerBtn>
                            )}
                          </EditorTop>

                          {editorMode === 'frontmatter' ? (
                            <FieldStack>
                              <SmallLabel>
                                Live YAML Frontmatter + Markdown Body (sanitized on render)
                              </SmallLabel>
                              <CodeTextarea
                                rows={14}
                                value={frontmatterDraft}
                                aria-label="Markdown frontmatter and body editor"
                                onChange={e => setFrontmatterDraft(e.currentTarget.value)}
                              />
                              <InlineGroup>
                                <PrimaryBtn
                                  type="button"
                                  onClick={() => {
                                    const parsed = parseMarkdownDocument(
                                      frontmatterDraft,
                                      activeCollection,
                                      activeItem.id,
                                    )
                                    const nextCol = upsertCmsItem(activeCollection, parsed)
                                    updateActiveCollection(
                                      nextCol,
                                      `Updated "${parsed.title}" from Markdown.`,
                                    )
                                  }}
                                >
                                  Apply Markdown
                                </PrimaryBtn>
                                <Btn
                                  type="button"
                                  onClick={() =>
                                    downloadTextFile(
                                      `${activeItem.slug}.md`,
                                      frontmatterDraft,
                                      'text/markdown;charset=utf-8',
                                    )
                                  }
                                >
                                  Export .md
                                </Btn>
                              </InlineGroup>
                            </FieldStack>
                          ) : (
                            <FieldStack>
                              <FieldGrid>
                                <FieldBlock>
                                  <FieldLabel htmlFor="cms-item-title">Title</FieldLabel>
                                  <Input
                                    id="cms-item-title"
                                    value={activeItem.title}
                                    onChange={e => updateActiveItem({ title: e.currentTarget.value })}
                                  />
                                </FieldBlock>
                                <FieldBlock>
                                  <FieldLabel htmlFor="cms-item-slug">Slug</FieldLabel>
                                  <Input
                                    id="cms-item-slug"
                                    value={activeItem.slug}
                                    onChange={e =>
                                      updateActiveItem({
                                        slug: slugifyCmsKey(e.currentTarget.value, activeItem.slug),
                                      })
                                    }
                                  />
                                </FieldBlock>
                                <FieldBlock>
                                  <FieldLabel htmlFor="cms-item-date">Date</FieldLabel>
                                  <Input
                                    id="cms-item-date"
                                    type="date"
                                    value={activeItem.publishedAt}
                                    onChange={e =>
                                      updateActiveItem({ publishedAt: e.currentTarget.value })
                                    }
                                  />
                                </FieldBlock>
                                <FieldBlock>
                                  <FieldLabel htmlFor="cms-item-summary">Summary</FieldLabel>
                                  <Input
                                    id="cms-item-summary"
                                    value={activeItem.summary}
                                    placeholder="Short excerpt for cards and RSS"
                                    onChange={e =>
                                      updateActiveItem({ summary: e.currentTarget.value })
                                    }
                                  />
                                </FieldBlock>
                              </FieldGrid>

                              {activeCollection.fields.length > 0 ? (
                                <FieldGrid>
                                  {activeCollection.fields.map(field => {
                                    const rawVal = activeItem.fields[field.key]
                                    const inputId = `cms-field-${field.key}`
                                    if (field.type === 'boolean') {
                                      return (
                                        <CheckField key={field.id}>
                                          <input
                                            id={inputId}
                                            type="checkbox"
                                            checked={Boolean(rawVal)}
                                            onChange={e =>
                                              updateItemField(field.key, e.currentTarget.checked)
                                            }
                                          />
                                          <FieldLabel htmlFor={inputId}>
                                            {field.label} <TypeTag>{field.type}</TypeTag>
                                          </FieldLabel>
                                        </CheckField>
                                      )
                                    }
                                    if (field.type === 'tags') {
                                      const str = Array.isArray(rawVal)
                                        ? rawVal.join(', ')
                                        : String(rawVal ?? '')
                                      return (
                                        <FieldBlock key={field.id}>
                                          <FieldLabel htmlFor={inputId}>
                                            {field.label} <TypeTag>{field.type}</TypeTag>
                                          </FieldLabel>
                                          <Input
                                            id={inputId}
                                            value={str}
                                            placeholder={field.placeholder || 'tag-a, tag-b'}
                                            onChange={e =>
                                              updateItemField(
                                                field.key,
                                                e.currentTarget.value
                                                  .split(',')
                                                  .map(s => s.trim())
                                                  .filter(Boolean),
                                              )
                                            }
                                          />
                                        </FieldBlock>
                                      )
                                    }
                                    if (field.type === 'markdown') {
                                      return (
                                        <FieldBlock key={field.id} style={{ gridColumn: '1 / -1' }}>
                                          <FieldLabel htmlFor={inputId}>
                                            {field.label} <TypeTag>{field.type}</TypeTag>
                                          </FieldLabel>
                                          <Textarea
                                            id={inputId}
                                            rows={2}
                                            value={String(rawVal ?? '')}
                                            onChange={e =>
                                              updateItemField(field.key, e.currentTarget.value)
                                            }
                                          />
                                        </FieldBlock>
                                      )
                                    }
                                    return (
                                      <FieldBlock key={field.id}>
                                        <FieldLabel htmlFor={inputId}>
                                          {field.label} <TypeTag>{field.type}</TypeTag>
                                        </FieldLabel>
                                        <Input
                                          id={inputId}
                                          type={
                                            field.type === 'number'
                                              ? 'number'
                                              : field.type === 'date'
                                                ? 'date'
                                                : field.type === 'url'
                                                  ? 'url'
                                                  : 'text'
                                          }
                                          value={String(rawVal ?? '')}
                                          placeholder={field.placeholder}
                                          onChange={e =>
                                            updateItemField(
                                              field.key,
                                              field.type === 'number'
                                                ? Number(e.currentTarget.value)
                                                : e.currentTarget.value,
                                            )
                                          }
                                        />
                                      </FieldBlock>
                                    )
                                  })}
                                </FieldGrid>
                              ) : null}

                              <FieldBlock>
                                <FieldLabel htmlFor="cms-item-body">
                                  Markdown Body <TypeTag>sanitized</TypeTag>
                                </FieldLabel>
                                <CodeTextarea
                                  id="cms-item-body"
                                  rows={6}
                                  value={activeItem.body}
                                  onChange={e => updateActiveItem({ body: e.currentTarget.value })}
                                />
                              </FieldBlock>

                              <PreviewCard>
                                <SmallLabel>SANITIZED HTML PREVIEW</SmallLabel>
                                <PreviewProse
                                  dangerouslySetInnerHTML={{
                                    __html: renderSafeMarkdown(activeItem.body),
                                  }}
                                />
                              </PreviewCard>
                            </FieldStack>
                          )}
                        </>
                      ) : (
                        <EmptyHint>Select or create an item on the left to edit it.</EmptyHint>
                      )}
                    </ItemEditorCol>
                  </ItemsSplit>
                ) : null}

                {activeTab === 'schema' ? (
                  <FieldStack>
                    <ListTop>
                      <div>
                        <SubTitle>{activeCollection.name} Schema</SubTitle>
                        <EmptyHint>
                          Slug: <code>/{activeCollection.slug}</code> · Supports typed fields:{' '}
                          {CMS_FIELD_TYPES.join(', ')}.
                        </EmptyHint>
                      </div>
                      {collections.length > 1 ? (
                        confirmDeleteColId === activeCollection.id ? (
                          <InlineGroup>
                            <DangerBtn
                              type="button"
                              onClick={() => {
                                const remaining = collections.filter(
                                  c => c.id !== activeCollection.id,
                                )
                                onSaveCollections(
                                  remaining,
                                  `Removed collection "${activeCollection.name}".`,
                                )
                                setActiveCollectionId(remaining[0]?.id ?? '')
                                setConfirmDeleteColId(null)
                              }}
                            >
                              Confirm remove
                            </DangerBtn>
                            <Btn type="button" onClick={() => setConfirmDeleteColId(null)}>
                              Cancel
                            </Btn>
                          </InlineGroup>
                        ) : (
                          <DangerBtn
                            type="button"
                            onClick={() => setConfirmDeleteColId(activeCollection.id)}
                          >
                            Remove collection
                          </DangerBtn>
                        )
                      ) : null}
                    </ListTop>

                    {validationIssues.length > 0 ? (
                      <ValidationBox role="status">
                        {validationIssues.map((iss, idx) => (
                          <ValidationRow key={idx}>
                            <SevTag $severity={iss.severity}>
                              {iss.severity === 'error' ? 'Error' : 'Warning'}
                            </SevTag>
                            <span>{iss.message}</span>
                          </ValidationRow>
                        ))}
                      </ValidationBox>
                    ) : null}

                    <SchemaTable>
                      {activeCollection.fields.map(field => (
                        <SchemaRow key={field.id}>
                          <div>
                            <strong>{field.label}</strong>{' '}
                            <MonoCode>{field.key}</MonoCode>
                          </div>
                          <InlineGroup>
                            <TypeTag>{field.type}</TypeTag>
                            {field.required ? <ReqTag>required</ReqTag> : null}
                            <Btn
                              type="button"
                              aria-label={`Remove field ${field.key}`}
                              onClick={() =>
                                updateActiveCollection(
                                  removeCmsField(activeCollection, field.key),
                                  `Removed field "${field.key}".`,
                                )
                              }
                            >
                              Remove
                            </Btn>
                          </InlineGroup>
                        </SchemaRow>
                      ))}
                    </SchemaTable>

                    <AddFieldBox>
                      <SmallLabel>Add typed field</SmallLabel>
                      <ComposerRow>
                        <Input
                          value={newFieldLabel}
                          placeholder="Field label (e.g. Price, DOI, Tags)"
                          aria-label="New field label"
                          onChange={e => setNewFieldLabel(e.currentTarget.value)}
                        />
                        <MenuCell>
                          <MenuSelect
                            value={newFieldType}
                            ariaLabel="New field type"
                            options={CMS_FIELD_TYPES.map(t => ({ value: t, label: t }))}
                            onChange={setNewFieldType}
                          />
                        </MenuCell>
                        <CheckInline>
                          <input
                            type="checkbox"
                            checked={newFieldRequired}
                            onChange={e => setNewFieldRequired(e.currentTarget.checked)}
                          />
                          Required
                        </CheckInline>
                        <PrimaryBtn
                          type="button"
                          disabled={!newFieldLabel.trim()}
                          onClick={() => {
                            const updated = addCmsField(activeCollection, {
                              label: newFieldLabel,
                              type: newFieldType,
                              required: newFieldRequired,
                            })
                            updateActiveCollection(updated, `Added "${newFieldLabel}" (${newFieldType}).`)
                            setNewFieldLabel('')
                            setNewFieldRequired(false)
                          }}
                        >
                          <PlusGlyph />
                          Add field
                        </PrimaryBtn>
                      </ComposerRow>
                    </AddFieldBox>
                  </FieldStack>
                ) : null}

                {activeTab === 'bind' ? (
                  <FieldStack>
                    <SubTitle>Bind “{activeCollection.name}” into PureSite Page Template</SubTitle>
                    <EmptyHint>
                      Renders escaped, responsive HTML (zero scripts, sanitized URLs, 44px mobile touch
                      targets) directly into the chosen page and attaches managed CMS CSS once.
                    </EmptyHint>

                    <FieldGrid>
                      <FieldBlock>
                        <FieldLabel id="cms-bind-page-label" htmlFor="cms-bind-page">
                          Target page
                        </FieldLabel>
                        <MenuSelect
                          id="cms-bind-page"
                          labelId="cms-bind-page-label"
                          value={bindPage}
                          options={pages.map(p => ({ value: p.path, label: p.title || p.path, hint: p.path }))}
                          onChange={setBindPage}
                        />
                      </FieldBlock>
                      <FieldBlock>
                        <FieldLabel id="cms-bind-layout-label" htmlFor="cms-bind-layout">
                          Template layout
                        </FieldLabel>
                        <MenuSelect<CmsLayoutMode>
                          id="cms-bind-layout"
                          labelId="cms-bind-layout-label"
                          value={bindLayout}
                          options={LAYOUT_OPTIONS}
                          onChange={setBindLayout}
                        />
                      </FieldBlock>
                      {bindLayout === 'detail' && activeCollection.items.length > 0 ? (
                        <FieldBlock>
                          <FieldLabel id="cms-bind-item-label" htmlFor="cms-bind-item">
                            Entry to render
                          </FieldLabel>
                          <MenuSelect
                            id="cms-bind-item"
                            labelId="cms-bind-item-label"
                            value={bindItemSlug}
                            options={activeCollection.items.map(item => ({
                              value: item.slug,
                              label: item.title,
                              hint: `/${item.slug}`,
                            }))}
                            onChange={setBindItemSlug}
                          />
                        </FieldBlock>
                      ) : null}
                      {bindLayout !== 'detail' ? (
                        <CheckField $alignEnd>
                          <input
                            id="cms-bind-link-details"
                            type="checkbox"
                            checked={bindLinkDetails}
                            onChange={e => setBindLinkDetails(e.currentTarget.checked)}
                          />
                          <FieldLabel htmlFor="cms-bind-link-details">
                            Link cards/rows to static detail pages (/{activeCollection.slug}/&lt;slug&gt;.html)
                          </FieldLabel>
                        </CheckField>
                      ) : null}
                    </FieldGrid>

                    <InlineGroup>
                      <PrimaryBtn
                        type="button"
                        onClick={() =>
                          onBindCollectionToPage(activeCollection, {
                            page: bindPage,
                            layout: bindLayout,
                            itemSlug: bindLayout === 'detail' ? bindItemSlug : undefined,
                            linkToDetailPages: bindLinkDetails,
                          })
                        }
                      >
                        Bind to {bindPage}
                      </PrimaryBtn>
                      <Btn
                        type="button"
                        disabled={activeCollection.items.length === 0}
                        onClick={() => {
                          const conflicts = previewCollectionDetailPageConflicts(
                            document,
                            activeCollection,
                          )
                          if (conflicts.existingPaths.length > 0) {
                            setConfirmOverwriteDetails(true)
                          } else {
                            onGenerateDetailPages(activeCollection, { overwrite: false })
                          }
                        }}
                      >
                        Generate {activeCollection.items.length} Detail Page
                        {activeCollection.items.length === 1 ? '' : 's'}
                      </Btn>
                      <Btn type="button" onClick={() => copyText('bind-html', bindPreviewHtml)}>
                        <StableLabel
                          show={copiedKey === 'bind-html'}
                          idle="Copy rendered HTML"
                          done="Copied HTML"
                        />
                      </Btn>
                    </InlineGroup>

                    {confirmOverwriteDetails ? (
                      (() => {
                        const conflicts = previewCollectionDetailPageConflicts(
                          document,
                          activeCollection,
                        )
                        return (
                          <NoticeBox $kind="err" role="status">
                            <span>
                              {conflicts.existingPaths.length} detail page
                              {conflicts.existingPaths.length === 1 ? '' : 's'} already exist (
                              {conflicts.existingPaths.slice(0, 3).join(', ')}
                              {conflicts.existingPaths.length > 3 ? '…' : ''}). Choose whether to
                              skip or replace existing pages.
                            </span>
                            <InlineGroup style={{ marginTop: 8 }}>
                              <Btn
                                type="button"
                                onClick={() => {
                                  setConfirmOverwriteDetails(false)
                                  onGenerateDetailPages(activeCollection, { overwrite: false })
                                }}
                              >
                                Create new only
                              </Btn>
                              <DangerBtn
                                type="button"
                                onClick={() => {
                                  setConfirmOverwriteDetails(false)
                                  onGenerateDetailPages(activeCollection, { overwrite: true })
                                }}
                              >
                                Replace existing
                              </DangerBtn>
                              <Btn
                                type="button"
                                onClick={() => setConfirmOverwriteDetails(false)}
                              >
                                Cancel
                              </Btn>
                            </InlineGroup>
                          </NoticeBox>
                        )
                      })()
                    ) : null}

                    <PreviewCard>
                      <SmallLabel>ESCAPED TEMPLATE HTML PREVIEW</SmallLabel>
                      <CodeBlock>{bindPreviewHtml}</CodeBlock>
                    </PreviewCard>
                  </FieldStack>
                ) : null}

                {activeTab === 'io' ? (
                  <FieldStack>
                    <SubTitle>JSON & Markdown Import / Export</SubTitle>
                    {ioNotice ? (
                      <NoticeBox $kind={ioNotice.kind} role="status">
                        {ioNotice.text}
                      </NoticeBox>
                    ) : null}

                    <PreviewCard>
                      <ListTop>
                        <SmallLabel>EXPORT COLLECTION JSON ({activeCollection.slug}.json)</SmallLabel>
                        <InlineGroup>
                          <Btn
                            type="button"
                            onClick={() =>
                              copyText('json', exportCollectionJson(activeCollection))
                            }
                          >
                            <StableLabel show={copiedKey === 'json'} idle="Copy JSON" done="Copied JSON" />
                          </Btn>
                          <Btn
                            type="button"
                            onClick={() =>
                              downloadTextFile(
                                `${activeCollection.slug}.json`,
                                exportCollectionJson(activeCollection),
                                'application/json;charset=utf-8',
                              )
                            }
                          >
                            Download .json
                          </Btn>
                        </InlineGroup>
                      </ListTop>
                      <CodeBlock>{exportCollectionJson(activeCollection)}</CodeBlock>
                    </PreviewCard>

                    <FieldBlock>
                      <FieldLabel htmlFor="cms-import-json">
                        Import JSON (full collection object OR array of items into “{activeCollection.name}”)
                      </FieldLabel>
                      <CodeTextarea
                        id="cms-import-json"
                        rows={5}
                        value={jsonInput}
                        placeholder='[{"title": "New Release", "publishedAt": "2026-12-01", "summary": "Highlights", "body": "## Notes\nHello"}]'
                        onChange={e => setJsonInput(e.currentTarget.value)}
                      />
                      <InlineGroup>
                        <PrimaryBtn
                          type="button"
                          disabled={!jsonInput.trim()}
                          onClick={() => {
                            const res = importCollectionJson(jsonInput, activeCollection)
                            if (res.error || !res.collection) {
                              setIoNotice({ kind: 'err', text: res.error || 'Import failed.' })
                              return
                            }
                            const exists = collections.some(c => c.id === res.collection!.id)
                            const next = exists
                              ? collections.map(c => (c.id === res.collection!.id ? res.collection! : c))
                              : [...collections, res.collection!]
                            onSaveCollections(
                              next,
                              `Imported ${res.importedCount} item(s) into "${res.collection.name}".`,
                            )
                            setActiveCollectionId(res.collection.id)
                            setJsonInput('')
                            setIoNotice({
                              kind: 'ok',
                              text: `Imported ${res.importedCount} item(s) into "${res.collection.name}".`,
                            })
                          }}
                        >
                          Import JSON
                        </PrimaryBtn>
                      </InlineGroup>
                    </FieldBlock>

                    <FieldBlock>
                      <FieldLabel htmlFor="cms-import-md">
                        Import Markdown Document (Frontmatter + Body into “{activeCollection.name}”)
                      </FieldLabel>
                      <CodeTextarea
                        id="cms-import-md"
                        rows={5}
                        value={mdImportInput}
                        placeholder={'---\ntitle: Field Report\nslug: field-report\ndate: 2026-12-03\ntags: [notes, release]\n---\n\n## Summary\nMarkdown body here.'}
                        onChange={e => setMdImportInput(e.currentTarget.value)}
                      />
                      <InlineGroup>
                        <PrimaryBtn
                          type="button"
                          disabled={!mdImportInput.trim()}
                          onClick={() => {
                            const parsed = parseMarkdownDocument(mdImportInput, activeCollection)
                            const nextCol = upsertCmsItem(activeCollection, parsed)
                            updateActiveCollection(
                              nextCol,
                              `Imported Markdown entry "${parsed.title}".`,
                            )
                            setSelectedItemId(parsed.id)
                            setMdImportInput('')
                            setIoNotice({
                              kind: 'ok',
                              text: `Imported Markdown entry "${parsed.title}" into "${activeCollection.name}".`,
                            })
                          }}
                        >
                          Import Markdown
                        </PrimaryBtn>
                      </InlineGroup>
                    </FieldBlock>
                  </FieldStack>
                ) : null}

                {activeTab === 'feeds' ? (
                  <FieldStack>
                    <ListTop>
                      <div>
                        <SubTitle>Static RSS 2.0 & Sitemap 0.9 Feeds</SubTitle>
                        <EmptyHint>
                          Generated deterministically with strict XML escaping for base URL{' '}
                          <code>{baseUrl}</code>.
                        </EmptyHint>
                      </div>
                      <ModeToggle role="tablist" aria-label="XML Feed Preview">
                        <ModeBtn
                          type="button"
                          role="tab"
                          aria-selected={feedTab === 'rss'}
                          $active={feedTab === 'rss'}
                          onClick={() => setFeedTab('rss')}
                        >
                          rss.xml
                        </ModeBtn>
                        <ModeBtn
                          type="button"
                          role="tab"
                          aria-selected={feedTab === 'sitemap'}
                          $active={feedTab === 'sitemap'}
                          onClick={() => setFeedTab('sitemap')}
                        >
                          sitemap.xml
                        </ModeBtn>
                      </ModeToggle>
                    </ListTop>

                    <InlineGroup>
                      <Btn
                        type="button"
                        onClick={() =>
                          copyText(feedTab, feedTab === 'rss' ? rssXml : sitemapXml)
                        }
                      >
                        <StableLabel
                          show={copiedKey === feedTab}
                          idle={`Copy ${feedTab === 'rss' ? 'rss.xml' : 'sitemap.xml'}`}
                          done="Copied XML"
                        />
                      </Btn>
                      <PrimaryBtn
                        type="button"
                        onClick={() =>
                          downloadTextFile(
                            feedTab === 'rss' ? 'rss.xml' : 'sitemap.xml',
                            feedTab === 'rss' ? rssXml : sitemapXml,
                            'application/xml;charset=utf-8',
                          )
                        }
                      >
                        Download {feedTab === 'rss' ? 'rss.xml' : 'sitemap.xml'}
                      </PrimaryBtn>
                    </InlineGroup>

                    <CodeBlock data-testid="cms-xml-preview">
                      {feedTab === 'rss' ? rssXml : sitemapXml}
                    </CodeBlock>
                  </FieldStack>
                ) : null}
              </PaneBody>
            ) : (
              <PaneBody>
                <EmptyBlock>
                  <EmptyHint>No collections yet.</EmptyHint>
                  <PrimaryBtn type="button" onClick={() => setCreatingCol(true)}>
                    <PlusGlyph />
                    New collection
                  </PrimaryBtn>
                </EmptyBlock>
              </PaneBody>
            )}
          </Main>
        </Shell>

        <Footer>
          <FootNote>
            Stored locally in <code>site.json</code> · Strictly sanitized Markdown/HTML & XML feeds.
          </FootNote>
          <PrimaryBtn type="button" onClick={onClose}>Done</PrimaryBtn>
        </Footer>
      </Drawer>
    </Scrim>
  )
}

/* ── Look ─────────────────────────────────────────────────────────────────────
 * Chrome is the platform UI face (Geist); entry text the person writes is the content face.
 * Scale: 16/700 title · 13/500 body · 12/400 meta · 11/400 labels · 11/700 uppercase heads.
 * Highlights are square (0px): selected rows and tabs read by ground + hairline, never a stripe.
 * Below 768px the drawer is one scrolling column (no nested scrollers), controls are 44px.
 */

const NARROW = '(max-width: 768px)'
const TOUCH = '(pointer: coarse), (max-width: 768px)'
const UI_FONT = 'var(--platform-typography-font-family, system-ui, sans-serif)'
const CONTENT_FONT =
  'var(--platform-typography-font-family-content, var(--platform-typography-font-family, Georgia, serif))'
const MONO_FONT = 'var(--platform-typography-font-family-mono, ui-monospace, monospace)'

const Scrim = styled.div`
  position: fixed;
  inset: 0;
  z-index: var(--platform-z-index-zi-app-modal, 55);
  display: flex;
  justify-content: flex-end;
  background: rgb(12 12 14 / 0.38);

  :root[data-platform-theme='dark'] & { background: rgb(0 0 0 / 0.55); }
  :root[data-platform-surface-palette='sepia']:not([data-platform-theme='dark']) &,
  :root[data-theme='sepia']:not([data-platform-theme='dark']) & { background: rgb(51 38 15 / 0.32); }
`

const Drawer = styled.section`
  width: min(980px, 100vw);
  max-width: 100vw;
  height: 100%;
  min-width: 0;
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
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--n-line);
  background: var(--n-sheet);

  @media ${NARROW} { padding: 10px 12px; }
`

const HeaderLeft = styled.div`
  min-width: 0;
`

const HeaderActions = styled.div`
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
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

const ComposerBar = styled.div`
  flex: none;
  padding: 12px 16px;
  border-bottom: 1px solid var(--n-line);
  background: var(--n-panel);
  display: flex;
  flex-direction: column;
  gap: 10px;

  @media ${NARROW} { padding: 12px; }
`

const ComposerRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;

  > input { flex: 1 1 200px; width: auto; }
`

const MenuCell = styled.div`
  flex: 0 1 150px;
  min-width: 120px;

  @media ${NARROW} { flex: 1 1 140px; }
`

const Shell = styled.div`
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 208px minmax(0, 1fr);

  /* One scrolling column on phones and narrow windows: the rail sits above the views. */
  @media ${NARROW} {
    display: block;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
  }
`

const ColRail = styled.aside`
  min-height: 0;
  border-right: 1px solid var(--n-line);
  background: var(--n-panel);
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-gutter: stable;
  display: flex;
  flex-direction: column;

  @media ${NARROW} {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    overflow: visible;
    border-right: 0;
    border-bottom: 1px solid var(--n-line);
  }
`

const RailHead = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 12px 12px 6px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--n-faint);

  @media ${NARROW} { grid-column: 1 / -1; }
`

const Count = styled.span`
  display: inline-block;
  min-width: 2ch;
  margin-left: 6px;
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0;
  text-align: center;
  font-variant-numeric: tabular-nums;
  color: var(--n-faint);

  ${RailHead} & { margin-left: 0; }
`

const ColRow = styled.div<{ $active: boolean }>`
  border-bottom: 1px solid var(--n-fence);
  ${({ $active }) => ($active ? selectedRow : '')}
`

const ColRowBtn = styled.button`
  width: 100%;
  min-width: 0;
  text-align: left;
  padding: 9px 12px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--n-ink);
  font: inherit;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;

  &:hover { background: var(--n-hover); }
  &[aria-current='true'], &[aria-current='true']:hover { background: transparent; }
  &:focus-visible { outline: 2px solid var(--p-text); outline-offset: -2px; }

  @media ${TOUCH} { min-height: 44px; justify-content: center; }
`

const ColName = styled.span`
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const ColMeta = styled.span`
  font-size: 12px;
  font-weight: 400;
  color: var(--n-faint);
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const Main = styled.div`
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;

  @media ${NARROW} { display: block; }
`

const TabBar = styled.div`
  flex: none;
  display: flex;
  flex-wrap: nowrap;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  border-bottom: 1px solid var(--n-line);
  background: var(--n-panel);

  &::-webkit-scrollbar { display: none; }

  @media ${NARROW} {
    position: sticky;
    top: 0;
    z-index: 2;
  }
`

const TabBtn = styled.button<{ $active: boolean }>`
  flex: none;
  display: inline-flex;
  align-items: center;
  height: 38px;
  padding: 0 14px;
  border: 0;
  border-right: 1px solid var(--n-fence);
  border-radius: 0;
  background: ${({ $active }) => ($active ? 'var(--n-sheet)' : 'transparent')};
  /* A straight 2px rule on the open tab, square at both ends. */
  box-shadow: ${({ $active }) => ($active ? 'inset 0 -2px 0 var(--p-text)' : 'none')};
  color: ${({ $active }) => ($active ? 'var(--n-ink)' : 'var(--n-soft)')};
  font: inherit;
  font-size: 13px;
  /* Same weight open or not, so the strip never shifts when a tab is chosen. */
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;

  &:hover { color: var(--n-ink); background: ${({ $active }) => ($active ? 'var(--n-sheet)' : 'var(--n-hover)')}; }
  &:focus-visible { outline: 2px solid var(--p-text); outline-offset: -2px; }

  @media ${TOUCH} { height: 44px; padding: 0 12px; }
`

const IssueDot = styled.span`
  width: 6px;
  height: 6px;
  margin-left: 6px;
  background: var(--b-amber);
`

const PaneBody = styled.div`
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-gutter: stable;
  padding: 16px;

  @media ${NARROW} {
    overflow: visible;
    padding: 12px;
  }
`

const IssueBanner = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-bottom: 14px;
  padding: 8px 8px 8px 12px;
  border: 1px solid var(--b-amber);
  background: var(--n-panel);
  font-size: 12px;
  font-weight: 400;
  color: var(--n-ink);

  > span { min-width: 0; flex: 1 1 220px; overflow-wrap: anywhere; }
  strong { font-weight: 700; }
`

const ItemsSplit = styled.div`
  display: grid;
  grid-template-columns: 228px minmax(0, 1fr);
  gap: 16px;

  @media ${NARROW} {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
`

const ItemListCol = styled.div`
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-right: 1px solid var(--n-fence);
  padding-right: 14px;

  @media ${NARROW} {
    border-right: 0;
    border-bottom: 1px solid var(--n-fence);
    padding-right: 0;
    padding-bottom: 12px;
  }
`

const ItemList = styled.div`
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--n-fence);
`

const ItemRowBtn = styled.button<{ $active: boolean }>`
  width: 100%;
  min-width: 0;
  text-align: left;
  padding: 8px 10px;
  border: 0;
  border-bottom: 1px solid var(--n-fence);
  border-radius: 0;
  background: transparent;
  color: var(--n-ink);
  font: inherit;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;

  &:hover { background: var(--n-hover); }
  &:focus-visible { outline: 2px solid var(--p-text); outline-offset: -2px; }
  ${({ $active }) => ($active ? selectedRow : '')}

  @media ${TOUCH} { min-height: 48px; justify-content: center; }
`

const ItemRowTitle = styled.span`
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const ItemRowSub = styled.span`
  font-size: 12px;
  font-weight: 400;
  color: var(--n-faint);
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const ItemEditorCol = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
`

const EditorTop = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`

const ListTop = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;

  > div { min-width: 0; }
`

const ModeToggle = styled.div`
  display: inline-flex;
  max-width: 100%;
  border: 1px solid var(--n-line);
  border-radius: 0;
`

const ModeBtn = styled.button<{ $active: boolean }>`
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

  @media ${TOUCH} { height: 44px; padding: 0 12px; }
`

const FieldStack = styled.div`
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
`

const FieldGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;

  @media (max-width: 640px) {
    grid-template-columns: minmax(0, 1fr);
  }
`

const FieldBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`

const FieldLabel = styled.label`
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 11px;
  font-weight: 400;
  color: var(--n-soft);
  overflow-wrap: anywhere;
`

const CheckField = styled.div<{ $alignEnd?: boolean }>`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 32px;
  align-self: ${({ $alignEnd }) => ($alignEnd ? 'end' : 'center')};

  input { flex: none; width: 16px; height: 16px; margin: 0; accent-color: var(--p-text); }
  label { font-size: 12px; color: var(--n-ink); }

  @media ${TOUCH} { min-height: 44px; }
`

const CheckInline = styled.label`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  font-size: 12px;
  color: var(--n-ink);
  cursor: pointer;

  input { width: 16px; height: 16px; margin: 0; accent-color: var(--p-text); }

  @media ${TOUCH} { min-height: 44px; }
`

const fieldLook = `
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  border: 1px solid var(--n-line);
  border-radius: 0;
  background: var(--n-sheet);
  color: var(--n-ink);
  font-size: 13px;
  font-weight: 400;

  &::placeholder { color: var(--n-faint); }
  &:hover { border-color: var(--n-strong); }
  &:focus { outline: none; border-color: var(--p-text); box-shadow: inset 0 0 0 1px var(--p-text); }
`

const Input = styled.input`
  ${fieldLook}
  height: 32px;
  padding: 0 10px;
  font-family: ${CONTENT_FONT};

  &[type='date'], &[type='number'] { font-family: ${UI_FONT}; font-variant-numeric: tabular-nums; }

  @media ${TOUCH} { height: 44px; }
`

const Textarea = styled.textarea`
  ${fieldLook}
  display: block;
  padding: 8px 10px;
  font-family: ${CONTENT_FONT};
  line-height: 1.5;
  resize: vertical;
`

const CodeTextarea = styled(Textarea)`
  font-family: ${MONO_FONT};
  font-size: 12px;
  line-height: 1.55;
  tab-size: 2;
`

const PreviewCard = styled.div`
  min-width: 0;
  border: 1px solid var(--n-line);
  background: var(--n-panel);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
`

const PreviewProse = styled.div`
  min-width: 0;
  font-family: ${CONTENT_FONT};
  font-size: 15px;
  font-weight: 400;
  line-height: 1.6;
  color: var(--n-ink);
  overflow-wrap: anywhere;

  h1, h2, h3, h4, h5 { margin: 12px 0 4px; font-size: 16px; font-weight: 700; line-height: 1.3; }
  > :first-child { margin-top: 0; }
  p { margin: 6px 0; }
  ul, ol { margin: 6px 0 6px 20px; padding: 0; }
  a { color: var(--p-deep); text-underline-offset: 2px; }
  blockquote { margin: 8px 0; padding-left: 12px; border-left: 2px solid var(--n-strong); color: var(--n-soft); }
  pre { overflow-x: auto; padding: 8px 10px; background: var(--n-sheet); border: 1px solid var(--n-fence); }
  code { font-family: ${MONO_FONT}; font-size: 12px; }
`

const CodeBlock = styled.pre`
  margin: 0;
  min-width: 0;
  max-width: 100%;
  max-height: 320px;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 10px 12px;
  border: 1px solid var(--n-line);
  background: var(--n-sheet);
  color: var(--n-ink);
  font-family: ${MONO_FONT};
  font-size: 12px;
  line-height: 1.55;
  white-space: pre;
  tab-size: 2;

  /* A phone wraps long lines instead of scrolling them sideways. */
  @media (max-width: 480px) {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
`

const SchemaTable = styled.div`
  display: flex;
  flex-direction: column;
  border: 1px solid var(--n-line);
  border-bottom: 0;
`

const SchemaRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  padding: 8px 10px 8px 12px;
  border-bottom: 1px solid var(--n-line);
  background: var(--n-sheet);

  > div:first-child { min-width: 0; overflow-wrap: anywhere; }
  strong { font-size: 13px; font-weight: 600; }
`

const AddFieldBox = styled.div`
  padding: 12px;
  border: 1px solid var(--n-line);
  background: var(--n-panel);
  display: flex;
  flex-direction: column;
  gap: 8px;
`

const ValidationBox = styled.div`
  padding: 10px 12px;
  border: 1px solid var(--b-amber);
  background: var(--n-panel);
  font-size: 12px;
  font-weight: 400;
  display: flex;
  flex-direction: column;
  gap: 6px;
`

const ValidationRow = styled.div`
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;

  > span:last-child { min-width: 0; overflow-wrap: anywhere; }
`

const SevTag = styled.span<{ $severity: 'error' | 'warning' }>`
  flex: none;
  padding: 1px 6px;
  border-radius: 0;
  font-size: 11px;
  font-weight: 700;
  background: ${({ $severity }) => ($severity === 'error' ? 'var(--p-failed-text)' : 'var(--b-amber)')};
  color: ${({ $severity }) => ($severity === 'error' ? 'var(--p-failed-on-text)' : 'var(--b-on-amber)')};
`

const NoticeBox = styled.div<{ $kind: 'ok' | 'err' }>`
  padding: 9px 12px;
  border: 1px solid
    ${({ $kind }) => ($kind === 'err' ? 'var(--p-failed-text)' : 'var(--p-done-text)')};
  background: var(--n-panel);
  color: ${({ $kind }) => ($kind === 'err' ? 'var(--p-failed-text)' : 'var(--p-done-text)')};
  font-size: 12px;
  font-weight: 600;
  overflow-wrap: anywhere;
`

const SmallLabel = styled.div`
  min-width: 0;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--n-faint);
  overflow-wrap: anywhere;
`

const SubTitle = styled.h3`
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--n-ink);
  overflow-wrap: anywhere;
`

const EmptyHint = styled.p`
  margin: 2px 0 0;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.45;
  color: var(--n-soft);
  overflow-wrap: anywhere;

  code { font-family: ${MONO_FONT}; font-size: 12px; color: var(--n-ink); }
`

const EmptyBlock = styled.div`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 14px 10px;
`

const MonoCode = styled.code`
  font-family: ${MONO_FONT};
  font-size: 11px;
  color: var(--n-faint);
`

const TypeTag = styled.span`
  padding: 1px 6px;
  border: 1px solid var(--n-line);
  border-radius: 0;
  background: var(--n-panel);
  color: var(--n-soft);
  font-family: ${MONO_FONT};
  font-size: 11px;
  font-weight: 400;
  line-height: 1.4;
`

const ReqTag = styled(TypeTag)`
  border-color: var(--n-strong);
  color: var(--n-ink);
  font-weight: 700;
`

const InlineGroup = styled.div`
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  max-width: 100%;
`

const Stack = styled.span`
  display: inline-grid;

  > span { grid-area: 1 / 1; text-align: center; }
`

const touch = `
  @media ${TOUCH} { &&& { height: auto; min-height: 44px; padding: 0 14px; } }
`

const Btn = styled.button`
  ${quiet}
  font-family: inherit;
  &[data-active] { border-color: var(--n-strong); background: var(--n-selected); box-shadow: none; }
  ${touch}
`

const PrimaryBtn = styled.button`
  ${quiet}
  ${primaryLook}
  font-family: inherit;
  ${touch}
`

const DangerBtn = styled.button`
  ${quiet}
  font-family: inherit;
  border-color: var(--p-failed-text);
  color: var(--p-failed-text);

  &:hover:not(:disabled) { border-color: var(--p-failed-text); background: var(--n-hover); }
  ${touch}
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

  code { font-family: ${MONO_FONT}; font-size: 11px; }
`

