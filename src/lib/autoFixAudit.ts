/**
 * Live Desktop (1280px) / Mobile (390px) Responsive & Accessibility Auto-Fix Engine.
 *
 * Pure, deterministic TypeScript module (works identically in Node and browsers)
 * using exact WCAG 2.1 / 2.2 relative luminance math matching
 * `packages/pure-primitives/src/integrityCore.ts`.
 *
 * Detects and provides 1-click Auto-Fix patches for all 4 core categories:
 *  1. Horizontal Overflow (fixed oversized widths, unwrapping tables/images at 390px)
 *  2. WCAG Color Contrast (< 4.5:1 normal text, < 3.0:1 large text)
 *  3. Missing Image `alt` Text (missing, blank, or filename-only `alt` on `<img>`)
 *  4. Tiny Tap Targets (interactive controls smaller than 44×44px on mobile)
 */
import { readDesignTokens, withDesignTokens } from './designTokens'
import type { LayoutRead } from './responsiveCheck'
import { escapeHtml, type SiteDocument } from './siteDocument'
import { FOUNDATION_END } from './siteFoundation'

export type AutoFixCategory =
  | 'horizontal-overflow'
  | 'wcag-contrast'
  | 'missing-alt'
  | 'tiny-tap-target'

export type AutoFixViewport = 'mobile-390' | 'desktop-1280' | 'both'

export interface RgbColor {
  readonly r: number
  readonly g: number
  readonly b: number
}

export interface WcagContrastEvaluation {
  readonly foreground: string
  readonly background: string
  readonly ratio: number
  readonly passesAaNormal: boolean
  readonly passesAaLarge: boolean
  readonly passesAaUi: boolean
  readonly passesAaaNormal: boolean
  readonly passesAaaLarge: boolean
}

export type AutoFixTarget =
  | {
      kind: 'html-overflow-element'
      page: string
      tagName: string
      occurrence: number
    }
  | {
      kind: 'html-table-wrap'
      page: string
      occurrence: number
    }
  | {
      kind: 'css-overflow-rule'
      selectorHint: string
      ruleStart: number
      ruleEnd: number
    }
  | {
      kind: 'token-contrast'
      tokenKey: 'ink' | 'inkSoft'
      suggestedHex: string
    }
  | {
      kind: 'html-inline-contrast'
      page: string
      tagName: string
      occurrence: number
      suggestedHex: string
    }
  | {
      kind: 'html-img-alt'
      page: string
      occurrence: number
      suggestedAlt: string
    }
  | {
      kind: 'html-tap-target'
      page: string
      tagName: string
      occurrence: number
    }
  | {
      kind: 'css-mobile-safety'
      mode: 'overflow' | 'tap-target'
    }

export interface AutoFixIssue {
  id: string
  category: AutoFixCategory
  viewport: AutoFixViewport
  severity: 'error' | 'warning'
  wcag: string
  page: string
  title: string
  detail: string
  snippet?: string
  fixLabel: string
  safeAutoFix: boolean
  target: AutoFixTarget
}

export interface AutoFixCategorySummary {
  category: AutoFixCategory
  label: string
  issueCount: number
  status: 'pass' | 'fail'
}

export interface AutoFixAuditReport {
  page: string
  score: number
  passed: boolean
  grade: 'Pass' | 'Needs fixes'
  desktopIssues: number
  mobileIssues: number
  issues: AutoFixIssue[]
  categories: AutoFixCategorySummary[]
}

export const AUTOFIX_CSS_START = '/* autofix-responsive:start */'
export const AUTOFIX_CSS_END = '/* autofix-responsive:end */'

// ── Exact WCAG 2.1 / 2.2 Luminance & Contrast Math (matches integrityCore.ts) ──

const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  lightgray: '#d3d3d3',
  lightgrey: '#d3d3d3',
  darkgray: '#a9a9a9',
  darkgrey: '#a9a9a9',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  orange: '#ffa500',
  purple: '#800080',
  navy: '#000080',
  teal: '#008080',
}

/** Parse `#rgb`, `#rrggbb`, `rgb(r, g, b)`, opaque `rgba(r, g, b, 1)`, or named CSS color. */
export function parseColorToRgb(color: string): RgbColor | null {
  const raw = (color || '').trim().toLowerCase().replace(/\s*!important\s*$/i, '')
  const s = NAMED_COLORS[raw] ?? raw
  const hex3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s)
  if (hex3) {
    return {
      r: Number.parseInt(hex3[1]! + hex3[1]!, 16),
      g: Number.parseInt(hex3[2]! + hex3[2]!, 16),
      b: Number.parseInt(hex3[3]! + hex3[3]!, 16),
    }
  }
  const hex6 = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(s)
  if (hex6) {
    return {
      r: Number.parseInt(hex6[1]!, 16),
      g: Number.parseInt(hex6[2]!, 16),
      b: Number.parseInt(hex6[3]!, 16),
    }
  }
  const rgb =
    /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})(?:\s*[,/]\s*([0-9.]+))?\s*\)$/.exec(
      s,
    )
  if (rgb) {
    const r = Number(rgb[1])
    const g = Number(rgb[2])
    const b = Number(rgb[3])
    const a = rgb[4] !== undefined ? Number(rgb[4]) : 1
    if (r <= 255 && g <= 255 && b <= 255 && a >= 0.99) {
      return { r, g, b }
    }
  }
  return null
}

function linearizeChannel(c8: number): number {
  const c = c8 / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** Exact WCAG 2.1 / 2.2 relative luminance (0.0 = black, 1.0 = white). */
export function wcagRelativeLuminance(color: string | RgbColor): number {
  const rgb = typeof color === 'string' ? parseColorToRgb(color) : color
  if (!rgb) {
    throw new Error(`Unsupported color format: "${String(color)}"`)
  }
  return (
    0.2126 * linearizeChannel(rgb.r) +
    0.7152 * linearizeChannel(rgb.g) +
    0.0722 * linearizeChannel(rgb.b)
  )
}

/** Exact WCAG 2.1 / 2.2 contrast ratio between two opaque colors (1.0 .. 21.0). */
export function wcagContrastRatio(
  foreground: string | RgbColor,
  background: string | RgbColor,
): number {
  const l1 = wcagRelativeLuminance(foreground)
  const l2 = wcagRelativeLuminance(background)
  const hi = Math.max(l1, l2)
  const lo = Math.min(l1, l2)
  return (hi + 0.05) / (lo + 0.05)
}

/** Evaluate a foreground/background pair against WCAG 2.2 AA and AAA thresholds. */
export function evaluateWcagContrast(
  foreground: string,
  background: string,
): WcagContrastEvaluation {
  const ratio = wcagContrastRatio(foreground, background)
  return {
    foreground,
    background,
    ratio,
    passesAaNormal: ratio >= 4.5,
    passesAaLarge: ratio >= 3.0,
    passesAaUi: ratio >= 3.0,
    passesAaaNormal: ratio >= 7.0,
    passesAaaLarge: ratio >= 4.5,
  }
}

function rgbToHex(rgb: RgbColor): string {
  const ch = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')
  return `#${ch(rgb.r)}${ch(rgb.g)}${ch(rgb.b)}`
}

/**
 * Compute the nearest accessible foreground hex color against `background`
 * by blending the original foreground toward dark ink (`#0b0d0f`) or white (`#ffffff`).
 */
export function findAccessibleForegroundHex(
  foreground: string | RgbColor,
  background: string | RgbColor,
  minRatio = 4.5,
): string {
  const fg = typeof foreground === 'string' ? parseColorToRgb(foreground) : foreground
  const bg = typeof background === 'string' ? parseColorToRgb(background) : background
  if (!bg) return '#14171a'
  const start = fg ?? { r: 100, g: 100, b: 100 }
  const targetRatio = minRatio + 0.25

  if (wcagContrastRatio(start, bg) >= minRatio) {
    return rgbToHex(start)
  }

  const darkAnchor: RgbColor = { r: 0, g: 0, b: 0 }
  const lightAnchor: RgbColor = { r: 255, g: 255, b: 255 }
  const darkMax = wcagContrastRatio(darkAnchor, bg)
  const lightMax = wcagContrastRatio(lightAnchor, bg)
  const anchor = darkMax >= lightMax ? darkAnchor : lightAnchor

  let lo = 0
  let hi = 1
  let best = anchor
  for (let i = 0; i < 24; i += 1) {
    const mid = (lo + hi) / 2
    const candidate: RgbColor = {
      r: start.r + (anchor.r - start.r) * mid,
      g: start.g + (anchor.g - start.g) * mid,
      b: start.b + (anchor.b - start.b) * mid,
    }
    const rounded: RgbColor = {
      r: Math.round(candidate.r),
      g: Math.round(candidate.g),
      b: Math.round(candidate.b),
    }
    if (wcagContrastRatio(rounded, bg) >= targetRatio) {
      best = rounded
      hi = mid
    } else {
      lo = mid
    }
  }
  const hex = rgbToHex(best)
  if (wcagContrastRatio(hex, bg) >= minRatio) {
    return hex
  }
  return rgbToHex(anchor)
}

// ── Deterministic Quote-Aware HTML Tag & Style Helpers ──────────────────────

type InheritedBg =
  | { kind: 'color'; rgb: RgbColor }
  | { kind: 'unknown' }
  | null

interface MatchedTag {
  tagName: string
  full: string
  start: number
  end: number
  occurrence: number
  inheritedBg: InheritedBg
}

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
])

const CSS_COLOR_TOKEN_RE =
  /rgba?\(\s*\d{1,3}\s*[, ]\s*\d{1,3}\s*[, ]\s*\d{1,3}(?:\s*[,/]\s*[0-9.]+)?\s*\)|#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|\b(?:black|white|gray|grey|silver|lightgray|lightgrey|darkgray|darkgrey|red|green|blue|yellow|orange|purple|navy|teal)\b/i

function parseBgFromDecls(decls: Map<string, string>): InheritedBg {
  const rawBg = decls.get('background-color') ?? decls.get('background')
  if (!rawBg) return null
  if (/(?:gradient\(|url\(|var\()/i.test(rawBg)) return { kind: 'unknown' }
  const token = CSS_COLOR_TOKEN_RE.exec(rawBg)
  if (!token) return { kind: 'unknown' }
  const rgb = parseColorToRgb(token[0])
  return rgb ? { kind: 'color', rgb } : { kind: 'unknown' }
}

interface ParsedTagAttr {
  name: string
  value: string | null
  start: number
  end: number
}

/** Quote-aware attribute tokenizer over a single opening tag `<tag ...>` so values are never re-parsed. */
function tokenizeTagAttributes(tag: string): ParsedTagAttr[] {
  const attrs: ParsedTagAttr[] = []
  const openMatch = /^<[a-zA-Z][a-zA-Z0-9-]*/.exec(tag)
  if (!openMatch) return attrs
  const closeIdx = tag.endsWith('/>') ? tag.length - 2 : tag.endsWith('>') ? tag.length - 1 : tag.length
  let i = openMatch[0].length

  while (i < closeIdx) {
    while (i < closeIdx && /\s/.test(tag[i]!)) i += 1
    if (i >= closeIdx) break
    const start = i
    while (i < closeIdx && !/[\s=/>]/.test(tag[i]!)) i += 1
    if (i === start) {
      i += 1
      continue
    }
    const name = tag.slice(start, i).toLowerCase()
    while (i < closeIdx && /\s/.test(tag[i]!)) i += 1
    let value: string | null = null
    if (i < closeIdx && tag[i] === '=') {
      i += 1
      while (i < closeIdx && /\s/.test(tag[i]!)) i += 1
      if (i < closeIdx && (tag[i] === '"' || tag[i] === "'")) {
        const quote = tag[i]!
        i += 1
        const valStart = i
        while (i < closeIdx && tag[i] !== quote) i += 1
        value = tag.slice(valStart, i)
        if (i < closeIdx && tag[i] === quote) i += 1
      } else {
        const valStart = i
        while (i < closeIdx && !/[\s>]/.test(tag[i]!)) i += 1
        value = tag.slice(valStart, i)
      }
    }
    attrs.push({ name, value, start, end: i })
  }
  return attrs
}

function getAttr(tag: string, name: string): string | null {
  const target = name.toLowerCase()
  const found = tokenizeTagAttributes(tag).find(a => a.name === target)
  return found ? (found.value ?? '') : null
}

function hasAttr(tag: string, name: string): boolean {
  const target = name.toLowerCase()
  return tokenizeTagAttributes(tag).some(a => a.name === target)
}

function parseStyleDeclarations(style: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const part of (style || '').split(';')) {
    const idx = part.indexOf(':')
    if (idx <= 0) continue
    const prop = part.slice(0, idx).trim().toLowerCase()
    const val = part.slice(idx + 1).trim()
    if (prop && val) map.set(prop, val)
  }
  return map
}

function serializeStyleDeclarations(map: Map<string, string>): string {
  return [...map.entries()].map(([k, v]) => `${k}: ${v}`).join('; ')
}

function setTagAttribute(tag: string, name: string, value: string): string {
  const escaped = escapeHtml(value)
  const target = name.toLowerCase()
  const existing = tokenizeTagAttributes(tag).find(a => a.name === target)
  if (existing) {
    return `${tag.slice(0, existing.start)}${name}="${escaped}"${tag.slice(existing.end)}`
  }
  return tag.replace(/\s*\/?>$/, match => ` ${name}="${escaped}"${match}`)
}

/** Collect CSS class names that explicitly declare a `background` or `background-color` rule in styles. */
function collectClassesWithCssBackground(css: string): Set<string> {
  const classes = new Set<string>()
  for (const rule of scanNonDesktopCssRules(css)) {
    const cleanBody = rule.body.replace(/\/\*[\s\S]*?\*\//g, '')
    if (!/(?:^|;)\s*background(?:-color)?\s*:/i.test(cleanBody)) continue
    for (const m of rule.selector.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g)) {
      classes.add(m[1]!)
    }
  }
  return classes
}

function scanOpenTags(html: string, bgClasses?: ReadonlySet<string>): MatchedTag[] {
  const tags: MatchedTag[] = []
  const counts = new Map<string, number>()
  const stack: Array<{ tagName: string; bg: InheritedBg }> = []

  const effectiveAncestorBg = (): InheritedBg => {
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      if (stack[i]!.bg !== null) return stack[i]!.bg
    }
    return null
  }

  // Skip HTML comments and <script>/<style> bodies while tracking open/close tags for inherited bg
  const tokenRe =
    /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<(\/?)([a-z][a-z0-9-]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi
  let m: RegExpExecArray | null
  while ((m = tokenRe.exec(html)) !== null) {
    if (!m[2]) continue
    const isClosing = m[1] === '/'
    const tagName = m[2].toLowerCase()
    if (isClosing) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i]!.tagName === tagName) {
          stack.splice(i, 1)
          break
        }
      }
      continue
    }
    const occ = counts.get(tagName) ?? 0
    counts.set(tagName, occ + 1)
    const selfClosing = /\/\s*>$/.test(m[0]) || VOID_TAGS.has(tagName)
    const decls = parseStyleDeclarations(getAttr(m[0], 'style') ?? '')
    let ownBg = parseBgFromDecls(decls)
    if (ownBg === null && bgClasses && bgClasses.size > 0) {
      const classList = (getAttr(m[0], 'class') ?? '').split(/\s+/).filter(Boolean)
      if (classList.some(cls => bgClasses.has(cls))) {
        ownBg = { kind: 'unknown' }
      }
    }
    const inheritedBg = ownBg ?? effectiveAncestorBg()
    tags.push({
      tagName,
      full: m[0],
      start: m.index,
      end: m.index + m[0].length,
      occurrence: occ,
      inheritedBg,
    })
    if (!selfClosing) {
      stack.push({ tagName, bg: ownBg })
    }
  }
  return tags
}

function replaceTagOccurrence(
  html: string,
  tagName: string,
  occurrence: number,
  updater: (tag: string) => string,
): string {
  const target = scanOpenTags(html).find(t => t.tagName === tagName && t.occurrence === occurrence)
  if (!target) return html
  const replacement = updater(target.full)
  return `${html.slice(0, target.start)}${replacement}${html.slice(target.end)}`
}

function parsePx(raw: string | undefined): number | null {
  if (!raw) return null
  const m = /^(\d+(?:\.\d+)?)\s*px$/i.exec(raw.trim().replace(/\s*!important$/i, ''))
  return m ? Number(m[1]) : null
}

function parseFontSizePx(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  // Only absolute px/pt units guarantee large-text eligibility without knowing ancestor font-size.
  const m = /^(\d+(?:\.\d+)?)(px|pt)$/i.exec(raw.trim().replace(/\s*!important$/i, ''))
  if (!m) return undefined
  const val = Number(m[1])
  const unit = m[2]!.toLowerCase()
  return unit === 'px' ? val : (val * 4) / 3
}

const FILENAME_ALT_RE =
  /^(?:img[_-]?\d+|dsc[_-]?\d+|screenshot|image|photo|figure|picture|graphic)(?:\.[a-z0-9]{2,5})?$/i

function suggestAltText(imgTag: string, surroundingHtml: string): string {
  const titleAttr = (getAttr(imgTag, 'title') ?? '').trim()
  if (titleAttr && !FILENAME_ALT_RE.test(titleAttr)) return titleAttr
  const ariaLabel = (getAttr(imgTag, 'aria-label') ?? '').trim()
  if (ariaLabel && !FILENAME_ALT_RE.test(ariaLabel)) return ariaLabel

  const figcaptionMatch = /<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i.exec(surroundingHtml)
  if (figcaptionMatch) {
    const cleanCaption = figcaptionMatch[1]!.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    if (cleanCaption.length >= 3) return cleanCaption.slice(0, 120)
  }

  const src = (getAttr(imgTag, 'src') ?? '').trim()
  if (src && !src.startsWith('data:')) {
    const base = src.split(/[?#]/)[0]!.split('/').pop() ?? ''
    const stem = base.replace(/\.[a-z0-9]{2,5}$/i, '')
    if (stem && !FILENAME_ALT_RE.test(base) && !FILENAME_ALT_RE.test(stem)) {
      const words = stem.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
      if (words.length >= 3) {
        return words.charAt(0).toUpperCase() + words.slice(1)
      }
    }
  }
  return 'Editorial illustration'
}

// ── Audit Scanner ───────────────────────────────────────────────────────────

function findUnwrappedTables(html: string): Array<{ occurrence: number; start: number; end: number; snippet: string }> {
  const results: Array<{ occurrence: number; start: number; end: number; snippet: string }> = []
  const tableRe = /<table\b((?:[^>"']|"[^"]*"|'[^']*')*)>[\s\S]*?<\/table>/gi
  let m: RegExpExecArray | null
  let occ = 0
  while ((m = tableRe.exec(html)) !== null) {
    const start = m.index
    const end = start + m[0].length
    const before = html.slice(Math.max(0, start - 220), start)
    const wrapped =
      /ps-table-scroll/i.test(before) ||
      /overflow-x\s*:\s*(?:auto|scroll)/i.test(before)
    const openTag = `<table${m[1] ?? ''}>`
    const style = getAttr(openTag, 'style') ?? ''
    const selfScrolls = /overflow-x\s*:\s*(?:auto|scroll)/i.test(style)
    if (!wrapped && !selfScrolls) {
      results.push({
        occurrence: occ,
        start,
        end,
        snippet: openTag.slice(0, 100),
      })
    }
    occ += 1
  }
  return results
}

interface ScannedCssRule {
  selector: string
  body: string
  ruleStart: number
  bodyStart: number
  bodyEnd: number
  ruleEnd: number
}

/**
 * Scan CSS rules outside desktop `@media (min-width: ...)` blocks, returning exact
 * character offsets in the original stylesheet so fixes never rewrite desktop media rules.
 */
function scanNonDesktopCssRules(css: string): ScannedCssRule[] {
  const rules: ScannedCssRule[] = []
  const len = css.length
  let i = 0
  // Stack of enclosing at-rules; true when inside a `@media (min-width: ...)` desktop block
  const atStack: boolean[] = []

  const skipComment = () => {
    if (css[i] === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2)
      i = end === -1 ? len : end + 2
      return true
    }
    return false
  }

  const skipWhitespaceAndComments = () => {
    while (i < len) {
      if (/\s/.test(css[i]!)) {
        i += 1
      } else if (!skipComment()) {
        break
      }
    }
  }

  while (i < len) {
    skipWhitespaceAndComments()
    if (i >= len) break
    if (css[i] === '}') {
      atStack.pop()
      i += 1
      continue
    }

    const ruleStart = i
    let headerEnd = i
    let quote: string | null = null
    while (i < len) {
      const ch = css[i]!
      if (quote) {
        if (ch === '\\') {
          i += 2
          continue
        }
        if (ch === quote) quote = null
        i += 1
        continue
      }
      if (ch === '"' || ch === "'") {
        quote = ch
        i += 1
        continue
      }
      if (skipComment()) continue
      if (ch === '{' || ch === ';' || ch === '}') {
        headerEnd = i
        break
      }
      i += 1
    }

    if (i >= len) break
    const delim = css[i]!
    const header = css.slice(ruleStart, headerEnd).replace(/\/\*[\s\S]*?\*\//g, '').trim()
    if (delim === ';') {
      i += 1
      continue
    }
    if (delim === '}') {
      atStack.pop()
      i += 1
      continue
    }

    // delim === '{'
    if (header.startsWith('@')) {
      const isDesktopMinWidth = /^@media\b[^;]*\(\s*min-width\s*:/i.test(header)
      const isNestedAt = /^@(?:media|supports|layer|container)\b/i.test(header)
      if (isNestedAt) {
        atStack.push(isDesktopMinWidth)
        i += 1
        continue
      }
      // Non-nested at-rule like @font-face / @keyframes: skip balanced braces
      let depth = 1
      i += 1
      while (i < len && depth > 0) {
        if (skipComment()) continue
        if (css[i] === '{') depth += 1
        else if (css[i] === '}') depth -= 1
        i += 1
      }
      continue
    }

    const bodyStart = i + 1
    let depth = 1
    i += 1
    quote = null
    while (i < len && depth > 0) {
      const ch = css[i]!
      if (quote) {
        if (ch === '\\') {
          i += 2
          continue
        }
        if (ch === quote) quote = null
        i += 1
        continue
      }
      if (ch === '"' || ch === "'") {
        quote = ch
        i += 1
        continue
      }
      if (skipComment()) continue
      if (ch === '{') depth += 1
      else if (ch === '}') depth -= 1
      i += 1
    }
    const bodyEnd = i - 1
    const ruleEnd = i
    const inDesktopMedia = atStack.some(Boolean)
    if (!inDesktopMedia && header && !header.startsWith(':root')) {
      rules.push({
        selector: header.slice(0, 80),
        body: css.slice(bodyStart, bodyEnd),
        ruleStart,
        bodyStart,
        bodyEnd,
        ruleEnd,
      })
    }
  }
  return rules
}

function findOversizedCssRules(
  css: string,
): Array<{ selector: string; widthPx: number; ruleStart: number; ruleEnd: number }> {
  const findings: Array<{ selector: string; widthPx: number; ruleStart: number; ruleEnd: number }> = []
  for (const rule of scanNonDesktopCssRules(css)) {
    const cleanBody = rule.body.replace(/\/\*[\s\S]*?\*\//g, '')
    const widthMatch = /(?:^|;)\s*(?:min-)?width\s*:\s*(\d+(?:\.\d+)?)px\b/i.exec(cleanBody)
    if (!widthMatch) continue
    const px = Number(widthMatch[1])
    if (px > 360 && !/max-width\s*:\s*100%/i.test(cleanBody)) {
      findings.push({
        selector: rule.selector,
        widthPx: px,
        ruleStart: rule.ruleStart,
        ruleEnd: rule.ruleEnd,
      })
    }
  }
  return findings
}

export function runAutoFixAudit(input: {
  document: SiteDocument
  page: string
  layoutReads?: Record<string, LayoutRead | null>
}): AutoFixAuditReport {
  const { document, page, layoutReads = {} } = input
  const html = document.pages[page] ?? ''
  const styles = document.styles ?? ''
  const issues: AutoFixIssue[] = []
  const tokens = readDesignTokens(styles)
  const bgClasses = collectClassesWithCssBackground(styles)
  const openTags = scanOpenTags(html, bgClasses)

  // ── 1. HORIZONTAL OVERFLOW (390px Mobile & 1280px Desktop) ────────────────
  for (const tag of openTags) {
    const styleStr = getAttr(tag.full, 'style') ?? ''
    const decls = parseStyleDeclarations(styleStr)
    const widthPx = parsePx(decls.get('width'))
    const minWidthPx = parsePx(decls.get('min-width'))
    const maxWidth = (decls.get('max-width') ?? '').toLowerCase()
    const hasMax100 = maxWidth === '100%' || maxWidth.includes('100%')
    const attrWidthRaw = getAttr(tag.full, 'width')
    const attrWidthPx =
      attrWidthRaw && /^\d+(?:\.\d+)?(?:px)?$/i.test(attrWidthRaw.trim())
        ? Number.parseFloat(attrWidthRaw)
        : null

    const oversizedInline =
      (widthPx !== null && widthPx > 360 && !hasMax100) ||
      (minWidthPx !== null && minWidthPx > 360)
    const oversizedAttr =
      (tag.tagName === 'img' || tag.tagName === 'iframe' || tag.tagName === 'table') &&
      attrWidthPx !== null &&
      attrWidthPx > 360 &&
      !hasMax100

    if (oversizedInline || oversizedAttr) {
      const px = Math.max(widthPx ?? 0, minWidthPx ?? 0, attrWidthPx ?? 0)
      issues.push({
        id: `overflow:el:${page}:${tag.tagName}:${tag.occurrence}`,
        category: 'horizontal-overflow',
        viewport: px > 1280 ? 'both' : 'mobile-390',
        severity: 'error',
        wcag: 'WCAG 1.4.10 Reflow (AA)',
        page,
        title: `<${tag.tagName}> fixed width ${Math.round(px)}px overflows 390px mobile viewport`,
        detail: `Fixed ${Math.round(px)}px sizing forces horizontal scrolling on phones without max-width: 100%.`,
        snippet: tag.full.slice(0, 120),
        fixLabel: 'Auto-Fix Overflow',
        safeAutoFix: true,
        target: {
          kind: 'html-overflow-element',
          page,
          tagName: tag.tagName,
          occurrence: tag.occurrence,
        },
      })
    }
  }

  for (const tbl of findUnwrappedTables(html)) {
    issues.push({
      id: `overflow:table:${page}:${tbl.occurrence}`,
      category: 'horizontal-overflow',
      viewport: 'mobile-390',
      severity: 'warning',
      wcag: 'WCAG 1.4.10 Reflow (AA)',
      page,
      title: `<table> #${tbl.occurrence + 1} has no responsive scroll wrapper at 390px`,
      detail: 'Unwrapped data tables can push past the 390px phone viewport edge. Wrap in an overflow-x: auto container.',
      snippet: tbl.snippet,
      fixLabel: 'Wrap Table Safely',
      safeAutoFix: true,
      target: {
        kind: 'html-table-wrap',
        page,
        occurrence: tbl.occurrence,
      },
    })
  }

  for (const rule of findOversizedCssRules(styles)) {
    issues.push({
      id: `overflow:css:${rule.selector}:${rule.ruleStart}`,
      category: 'horizontal-overflow',
      viewport: rule.widthPx > 1280 ? 'both' : 'mobile-390',
      severity: 'error',
      wcag: 'WCAG 1.4.10 Reflow (AA)',
      page,
      title: `CSS rule "${rule.selector}" sets fixed ${Math.round(rule.widthPx)}px width`,
      detail: `Hard-coded ${Math.round(rule.widthPx)}px width in styles/site.css overflows 390px mobile viewports.`,
      fixLabel: 'Make Rule Fluid',
      safeAutoFix: true,
      target: {
        kind: 'css-overflow-rule',
        selectorHint: rule.selector,
        ruleStart: rule.ruleStart,
        ruleEnd: rule.ruleEnd,
      },
    })
  }

  for (const [label, read] of Object.entries(layoutReads)) {
    if (!read) continue
    if (read.scrollWidth > read.width + 1) {
      issues.push({
        id: `overflow:measured:${label}`,
        category: 'horizontal-overflow',
        viewport: read.width <= 480 ? 'mobile-390' : 'desktop-1280',
        severity: 'error',
        wcag: 'WCAG 1.4.10 Reflow (AA)',
        page,
        title: `Rendered page scrolls sideways (${Math.round(read.scrollWidth)}px in ${read.width}px frame)`,
        detail: `Measured layout width exceeds ${read.width}px viewport. Apply responsive overflow containment rules and re-measure.`,
        fixLabel: 'Apply Overflow Guard',
        safeAutoFix: true,
        target: {
          kind: 'css-mobile-safety',
          mode: 'overflow',
        },
      })
    }
  }

  // ── 2. WCAG COLOR CONTRAST (exact integrityCore.ts math) ──────────────────
  const bodyEval = evaluateWcagContrast(tokens.ink, tokens.ground)
  if (!bodyEval.passesAaNormal) {
    const suggestedHex = findAccessibleForegroundHex(tokens.ink, tokens.ground, 4.5)
    issues.push({
      id: 'contrast:token:ink',
      category: 'wcag-contrast',
      viewport: 'both',
      severity: 'error',
      wcag: 'WCAG 1.4.3 Contrast Minimum (AA)',
      page,
      title: `Body ink contrast is ${bodyEval.ratio.toFixed(2)}:1 (below 4.5:1 AA)`,
      detail: `Site token --ink (${tokens.ink}) on --ground (${tokens.ground}) fails WCAG AA. Suggested accessible ink: ${suggestedHex}.`,
      fixLabel: `Set Ink ${suggestedHex}`,
      safeAutoFix: true,
      target: {
        kind: 'token-contrast',
        tokenKey: 'ink',
        suggestedHex,
      },
    })
  }

  const mutedEval = evaluateWcagContrast(tokens.inkSoft, tokens.ground)
  if (!mutedEval.passesAaNormal) {
    const suggestedHex = findAccessibleForegroundHex(tokens.inkSoft, tokens.ground, 4.5)
    issues.push({
      id: 'contrast:token:inkSoft',
      category: 'wcag-contrast',
      viewport: 'both',
      severity: 'warning',
      wcag: 'WCAG 1.4.3 Contrast Minimum (AA)',
      page,
      title: `Muted ink contrast is ${mutedEval.ratio.toFixed(2)}:1 (below 4.5:1 AA)`,
      detail: `Site token --ink-soft (${tokens.inkSoft}) on --ground (${tokens.ground}) fails WCAG AA for body text. Suggested: ${suggestedHex}.`,
      fixLabel: `Set Muted ${suggestedHex}`,
      safeAutoFix: true,
      target: {
        kind: 'token-contrast',
        tokenKey: 'inkSoft',
        suggestedHex,
      },
    })
  }

  for (const tag of openTags) {
    const styleStr = getAttr(tag.full, 'style') ?? ''
    if (!styleStr) continue
    const decls = parseStyleDeclarations(styleStr)
    const rawFg = decls.get('color')
    if (!rawFg) continue
    const fgRgb = parseColorToRgb(rawFg)
    if (!fgRgb) continue

    // Resolve effective background: own inline background -> inherited ancestor inline background -> site ground.
    // If own or ancestor inline background is non-parseable (gradient/var/image), skip rather than guessing site ground.
    if (tag.inheritedBg?.kind === 'unknown') continue
    const bgRgb =
      tag.inheritedBg?.kind === 'color' ? tag.inheritedBg.rgb : parseColorToRgb(tokens.ground)
    if (!bgRgb) continue

    const ratio = wcagContrastRatio(fgRgb, bgRgb)
    const fontSizePx = parseFontSizePx(decls.get('font-size'))
    const rawFw = (decls.get('font-weight') ?? '').toLowerCase()
    const isBold = rawFw
      ? rawFw === 'bold' || rawFw === 'bolder' || Number(rawFw) >= 700
      : tag.tagName === 'h1' || tag.tagName === 'h2' || tag.tagName === 'strong' || tag.tagName === 'b'
    const isLargeText =
      fontSizePx !== undefined && (fontSizePx >= 24 || (isBold && fontSizePx >= 18.66))
    const minRequired = isLargeText ? 3.0 : 4.5

    if (ratio < minRequired) {
      const suggestedHex = findAccessibleForegroundHex(fgRgb, bgRgb, minRequired)
      const verifiedSafe = wcagContrastRatio(suggestedHex, bgRgb) >= minRequired
      issues.push({
        id: `contrast:inline:${page}:${tag.tagName}:${tag.occurrence}`,
        category: 'wcag-contrast',
        viewport: 'both',
        severity: 'error',
        wcag: 'WCAG 1.4.3 Contrast Minimum (AA)',
        page,
        title: `<${tag.tagName}> contrast is ${ratio.toFixed(2)}:1 (needs >= ${minRequired.toFixed(1)}:1)`,
        detail: `Inline text color ${rawFg} against ${rgbToHex(bgRgb)} fails WCAG 2.2 AA (${isLargeText ? 'large text' : 'normal text'}). Patch to ${suggestedHex}.`,
        snippet: tag.full.slice(0, 120),
        fixLabel: `Auto-Fix (${suggestedHex})`,
        safeAutoFix: verifiedSafe,
        target: {
          kind: 'html-inline-contrast',
          page,
          tagName: tag.tagName,
          occurrence: tag.occurrence,
          suggestedHex,
        },
      })
    }
  }

  // ── 3. MISSING IMAGE ALT TEXT ─────────────────────────────────────────────
  for (const tag of openTags) {
    if (tag.tagName !== 'img') continue
    const role = (getAttr(tag.full, 'role') ?? '').toLowerCase()
    const ariaHidden = (getAttr(tag.full, 'aria-hidden') ?? '').toLowerCase() === 'true'
    if (role === 'presentation' || role === 'none' || ariaHidden) continue

    const hasAlt = hasAttr(tag.full, 'alt')
    const altVal = (getAttr(tag.full, 'alt') ?? '').trim()
    const isFilenameAlt =
      altVal.length > 0 &&
      (FILENAME_ALT_RE.test(altVal) || /\.(?:png|jpe?g|gif|svg|webp)$/i.test(altVal))

    if (!hasAlt || !altVal || isFilenameAlt) {
      const surrounding = html.slice(Math.max(0, tag.start - 160), Math.min(html.length, tag.end + 180))
      const suggestedAlt = suggestAltText(tag.full, surrounding)
      const srcLabel = getAttr(tag.full, 'src') || 'image'
      const reason = !hasAlt
        ? 'missing alt attribute'
        : !altVal
          ? 'blank alt="" attribute'
          : `placeholder/filename alt "${altVal}"`
      issues.push({
        id: `alt:img:${page}:${tag.occurrence}`,
        category: 'missing-alt',
        viewport: 'both',
        severity: 'error',
        wcag: 'WCAG 1.1.1 Non-text Content (A)',
        page,
        title: `Image "${srcLabel.slice(0, 48)}" has ${reason}`,
        detail: `Screen readers need descriptive alternative text. Suggested alt: "${suggestedAlt}".`,
        snippet: tag.full.slice(0, 120),
        fixLabel: 'Auto-Fix Alt Text',
        safeAutoFix: true,
        target: {
          kind: 'html-img-alt',
          page,
          occurrence: tag.occurrence,
          suggestedAlt,
        },
      })
    }
  }

  // ── 4. TINY TAP TARGETS (< 44×44px on Mobile 390px) ───────────────────────
  for (const tag of openTags) {
    const isInteractive =
      tag.tagName === 'button' ||
      (tag.tagName === 'a' && hasAttr(tag.full, 'href')) ||
      tag.tagName === 'summary' ||
      (tag.tagName === 'input' && (getAttr(tag.full, 'type') ?? '').toLowerCase() !== 'hidden') ||
      (getAttr(tag.full, 'role') ?? '').toLowerCase() === 'button'
    if (!isInteractive) continue

    const styleStr = getAttr(tag.full, 'style') ?? ''
    if (!styleStr) continue
    const decls = parseStyleDeclarations(styleStr)
    const w = parsePx(decls.get('width'))
    const h = parsePx(decls.get('height'))
    const minW = parsePx(decls.get('min-width'))
    const minH = parsePx(decls.get('min-height'))
    const pad = parsePx(decls.get('padding'))
    const fs = parseFontSizePx(decls.get('font-size'))

    const explicitTooSmall =
      (w !== null && w < 44 && (minW === null || minW < 44)) ||
      (h !== null && h < 44 && (minH === null || minH < 44))
    const compactPaddingTooSmall =
      pad !== null &&
      pad <= 4 &&
      (fs === undefined || fs <= 14) &&
      (minH === null || minH < 44) &&
      (h === null || h < 44)

    if (explicitTooSmall || compactPaddingTooSmall) {
      const dims = `${w !== null ? `${Math.round(w)}px` : 'auto'} × ${h !== null ? `${Math.round(h)}px` : 'compact'}`
      issues.push({
        id: `tap:el:${page}:${tag.tagName}:${tag.occurrence}`,
        category: 'tiny-tap-target',
        viewport: 'mobile-390',
        severity: 'error',
        wcag: 'WCAG 2.5.8 Target Size (44×44px Mobile)',
        page,
        title: `Interactive <${tag.tagName}> (${dims}) is smaller than 44×44px touch target`,
        detail: 'Mobile touch targets below 44×44px cause mis-taps on 390px screens. Expand min-width & min-height to 44px.',
        snippet: tag.full.slice(0, 120),
        fixLabel: 'Enlarge to 44×44px',
        safeAutoFix: true,
        target: {
          kind: 'html-tap-target',
          page,
          tagName: tag.tagName,
          occurrence: tag.occurrence,
        },
      })
    }
  }

  for (const [label, read] of Object.entries(layoutReads)) {
    if (!read || read.width > 480) continue
    const tinyButtons = read.boxes.filter(
      b => b.kind === 'button' && (b.bottom - b.top < 43.5 || b.right - b.left < 43.5),
    )
    if (tinyButtons.length) {
      const sample = tinyButtons[0]!
      const bw = Math.round(sample.right - sample.left)
      const bh = Math.round(sample.bottom - sample.top)
      issues.push({
        id: `tap:measured:${label}`,
        category: 'tiny-tap-target',
        viewport: 'mobile-390',
        severity: 'warning',
        wcag: 'WCAG 2.5.5 / Mobile 44×44px Touch Target',
        page,
        title: `${tinyButtons.length} mobile button${tinyButtons.length === 1 ? '' : 's'} measured under 44×44px (${bw}×${bh}px)`,
        detail: 'Add mobile 44×44px touch-target sizing rules to styles/site.css and re-measure at 390px.',
        fixLabel: 'Add 44px Touch Rules',
        safeAutoFix: true,
        target: {
          kind: 'css-mobile-safety',
          mode: 'tap-target',
        },
      })
    }
  }

  const categories: AutoFixCategorySummary[] = (
    [
      ['horizontal-overflow', 'Overflow (390px)'],
      ['wcag-contrast', 'WCAG Contrast'],
      ['missing-alt', 'Image Alt'],
      ['tiny-tap-target', 'Tap Targets (44px)'],
    ] as const
  ).map(([category, label]) => {
    const count = issues.filter(i => i.category === category).length
    return {
      category,
      label,
      issueCount: count,
      status: count === 0 ? 'pass' : 'fail',
    }
  })

  const errors = issues.filter(i => i.severity === 'error').length
  const warnings = issues.filter(i => i.severity === 'warning').length
  const score = Math.max(0, Math.min(100, 100 - errors * 18 - warnings * 8))
  const desktopIssues = issues.filter(i => i.viewport === 'desktop-1280' || i.viewport === 'both').length
  const mobileIssues = issues.filter(i => i.viewport === 'mobile-390' || i.viewport === 'both').length

  return {
    page,
    score,
    passed: issues.length === 0,
    grade: issues.length === 0 ? 'Pass' : 'Needs fixes',
    desktopIssues,
    mobileIssues,
    issues,
    categories,
  }
}

// ── 1-Click Auto-Fix Transformations ────────────────────────────────────────

const AUTOFIX_SAFETY_CSS = `${AUTOFIX_CSS_START}
*, *::before, *::after {
  box-sizing: border-box;
}
img, video, iframe, svg {
  max-width: 100%;
  height: auto;
}
.ps-table-scroll {
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}
@media (max-width: 768px), (pointer: coarse) {
  button,
  a[href],
  summary,
  [role="button"],
  input[type="submit"],
  input[type="button"] {
    min-height: 44px;
    min-width: 44px;
  }
}
${AUTOFIX_CSS_END}`

export function withAutoFixSafetyCss(css: string): string {
  const start = css.indexOf(AUTOFIX_CSS_START)
  const end = css.indexOf(AUTOFIX_CSS_END)
  if (start >= 0 && end > start) {
    const before = css.slice(0, start).replace(/\s+$/, '')
    const after = css.slice(end + AUTOFIX_CSS_END.length).replace(/^\s+/, '')
    return [before, AUTOFIX_SAFETY_CSS, after].filter(Boolean).join('\n\n') + '\n'
  }
  const foundationEndIdx = css.indexOf(FOUNDATION_END)
  if (foundationEndIdx >= 0) {
    const splitAt = foundationEndIdx + FOUNDATION_END.length
    const before = css.slice(0, splitAt)
    const after = css.slice(splitAt).replace(/^\s+/, '')
    return [before, AUTOFIX_SAFETY_CSS, after].filter(Boolean).join('\n\n') + '\n'
  }
  return `${css.replace(/\s+$/, '')}\n\n${AUTOFIX_SAFETY_CSS}\n`
}

function patchCssOversizedRule(
  css: string,
  selectorHint: string,
  ruleStart?: number,
  ruleEnd?: number,
): string {
  const candidates = scanNonDesktopCssRules(css)
  const target =
    candidates.find(r => ruleStart !== undefined && r.ruleStart === ruleStart && r.ruleEnd === ruleEnd) ??
    candidates.find(r => r.selector === selectorHint && /(?:^|;)\s*(?:min-)?width\s*:\s*(\d+(?:\.\d+)?)px\b/i.test(r.body))
  if (!target) return withAutoFixSafetyCss(css)
  let nextBody = target.body.replace(
    /(^|;)(\s*)(min-)?width\s*:\s*(\d+(?:\.\d+)?)px/gi,
    (_wm, boundary: string, ws: string, minPrefix: string | undefined, px: string) => {
      if (Number(px) <= 360) return _wm
      return minPrefix
        ? `${boundary}${ws}min-width: 0; max-width: 100%`
        : `${boundary}${ws}width: min(${px}px, 100%); max-width: 100%`
    },
  )
  if (!/max-width\s*:\s*100%/i.test(nextBody)) {
    nextBody = `${nextBody.trimEnd()}; max-width: 100%;`
  }
  const patched = `${css.slice(0, target.bodyStart)}${nextBody}${css.slice(target.bodyEnd)}`
  return withAutoFixSafetyCss(patched)
}

export function applyAutoFix(document: SiteDocument, issue: AutoFixIssue): SiteDocument {
  const { target } = issue

  switch (target.kind) {
    case 'html-overflow-element': {
      const html = document.pages[target.page]
      if (html === undefined) return document
      const nextHtml = replaceTagOccurrence(html, target.tagName, target.occurrence, tag => {
        const decls = parseStyleDeclarations(getAttr(tag, 'style') ?? '')
        const w = parsePx(decls.get('width'))
        const minW = parsePx(decls.get('min-width'))
        if (w !== null && w > 360) {
          decls.set('width', `min(${Math.round(w)}px, 100%)`)
        }
        if (minW !== null && minW > 360) {
          decls.set('min-width', '0')
        }
        decls.set('max-width', '100%')
        decls.set('box-sizing', 'border-box')
        if (target.tagName === 'img') {
          decls.set('height', 'auto')
        }
        return setTagAttribute(tag, 'style', serializeStyleDeclarations(decls))
      })
      return {
        ...document,
        pages: { ...document.pages, [target.page]: nextHtml },
        styles: withAutoFixSafetyCss(document.styles),
      }
    }

    case 'html-table-wrap': {
      const html = document.pages[target.page]
      if (html === undefined) return document
      const tables = findUnwrappedTables(html)
      const matched = tables.find(t => t.occurrence === target.occurrence) ?? tables[0]
      if (!matched) return document
      const wrapped = `<div class="ps-table-scroll" style="overflow-x: auto; max-width: 100%;">${html.slice(matched.start, matched.end)}</div>`
      const nextHtml = `${html.slice(0, matched.start)}${wrapped}${html.slice(matched.end)}`
      return {
        ...document,
        pages: { ...document.pages, [target.page]: nextHtml },
        styles: withAutoFixSafetyCss(document.styles),
      }
    }

    case 'css-overflow-rule': {
      return {
        ...document,
        styles: patchCssOversizedRule(
          document.styles,
          target.selectorHint,
          target.ruleStart,
          target.ruleEnd,
        ),
      }
    }

    case 'css-mobile-safety': {
      return {
        ...document,
        styles: withAutoFixSafetyCss(document.styles),
      }
    }

    case 'token-contrast': {
      const tokens = readDesignTokens(document.styles)
      const nextTokens = {
        ...tokens,
        [target.tokenKey]: target.suggestedHex,
      }
      return {
        ...document,
        styles: withDesignTokens(document.styles, nextTokens),
      }
    }

    case 'html-inline-contrast': {
      const html = document.pages[target.page]
      if (html === undefined) return document
      const nextHtml = replaceTagOccurrence(html, target.tagName, target.occurrence, tag => {
        const decls = parseStyleDeclarations(getAttr(tag, 'style') ?? '')
        decls.set('color', target.suggestedHex)
        return setTagAttribute(tag, 'style', serializeStyleDeclarations(decls))
      })
      return {
        ...document,
        pages: { ...document.pages, [target.page]: nextHtml },
      }
    }

    case 'html-img-alt': {
      const html = document.pages[target.page]
      if (html === undefined) return document
      const nextHtml = replaceTagOccurrence(html, 'img', target.occurrence, tag =>
        setTagAttribute(tag, 'alt', target.suggestedAlt),
      )
      return {
        ...document,
        pages: { ...document.pages, [target.page]: nextHtml },
      }
    }

    case 'html-tap-target': {
      const html = document.pages[target.page]
      if (html === undefined) return document
      const nextHtml = replaceTagOccurrence(html, target.tagName, target.occurrence, tag => {
        const decls = parseStyleDeclarations(getAttr(tag, 'style') ?? '')
        const w = parsePx(decls.get('width'))
        const h = parsePx(decls.get('height'))
        if (w !== null && w < 44) decls.set('width', 'auto')
        if (h !== null && h < 44) decls.set('height', 'auto')
        decls.set('min-width', '44px')
        decls.set('min-height', '44px')
        if (!decls.get('display') || decls.get('display') === 'inline') {
          decls.set('display', 'inline-flex')
        }
        decls.set('align-items', 'center')
        decls.set('justify-content', 'center')
        if (parsePx(decls.get('padding')) !== null && (parsePx(decls.get('padding')) ?? 0) < 8) {
          decls.set('padding', '10px 14px')
        }
        return setTagAttribute(tag, 'style', serializeStyleDeclarations(decls))
      })
      return {
        ...document,
        pages: { ...document.pages, [target.page]: nextHtml },
        styles: withAutoFixSafetyCss(document.styles),
      }
    }
  }
}

/**
 * Apply all safe 1-click Auto-Fixes iteratively (re-scanning after each fix so
 * tag offsets and indices never drift) until clean or max passes reached.
 */
export function applyAllSafeAutoFixes(
  document: SiteDocument,
  page: string,
  layoutReads?: Record<string, LayoutRead | null>,
): { document: SiteDocument; fixedCount: number; report: AutoFixAuditReport } {
  let current = document
  let fixedCount = 0
  const maxPasses = 40
  const attemptedMeasuredIds = new Set<string>()

  for (let pass = 0; pass < maxPasses; pass += 1) {
    const report = runAutoFixAudit({ document: current, page, layoutReads })
    const nextFix = report.issues.find(
      i => i.safeAutoFix && !attemptedMeasuredIds.has(i.id),
    )
    if (!nextFix) {
      return { document: current, fixedCount, report }
    }
    if (nextFix.target.kind === 'css-mobile-safety') {
      attemptedMeasuredIds.add(nextFix.id)
    }
    const updated = applyAutoFix(current, nextFix)
    if (
      updated.styles === current.styles &&
      updated.pages[page] === current.pages[page]
    ) {
      if (nextFix.target.kind === 'css-mobile-safety') {
        continue
      }
      return { document: current, fixedCount, report }
    }
    current = updated
    fixedCount += 1
  }

  return {
    document: current,
    fixedCount,
    report: runAutoFixAudit({ document: current, page, layoutReads }),
  }
}
