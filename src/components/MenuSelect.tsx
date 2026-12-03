/**
 * A custom single-choice menu for polished drawers, in place of a native `<select>`.
 *
 * Listbox pattern: the trigger is a real button (so `<label htmlFor>` still names it), the
 * popover is a `role="listbox"` that takes focus and tracks the active option with
 * `aria-activedescendant`. Arrow keys, Home/End, Enter/Space, Escape and Tab behave as a
 * select does. While open, the wrapper carries `data-menu-open` so an enclosing drawer can
 * leave Escape to the menu instead of closing itself.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { styled } from 'styled-components'

export interface MenuOption<T extends string> {
  value: T
  label: string
  hint?: string
}

export function MenuSelect<T extends string>({
  id,
  value,
  options,
  onChange,
  ariaLabel,
  labelId,
  disabled = false,
}: {
  id?: string
  value: T
  options: ReadonlyArray<MenuOption<T>>
  onChange: (next: T) => void
  /** Name for a trigger with no `<label>`; the current choice is appended for screen readers. */
  ariaLabel?: string
  /** Id of a visible `<label>`; the trigger is then named "<label> <choice>". */
  labelId?: string
  disabled?: boolean
}): React.ReactElement {
  const autoId = useId()
  const baseId = id ?? `menu-${autoId}`
  const valueId = `${baseId}-value`
  const listId = `${baseId}-list`
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const selectedIndex = Math.max(
    0,
    options.findIndex(option => option.value === value),
  )
  const current = options[selectedIndex]

  useEffect(() => {
    if (!open) return
    listRef.current?.focus()
    const onDown = (event: MouseEvent): void => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false)
    }
    window.document.addEventListener('mousedown', onDown)
    return () => window.document.removeEventListener('mousedown', onDown)
  }, [open])

  useEffect(() => {
    if (!open) return
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
    node?.scrollIntoView?.({ block: 'nearest' })
  }, [open, activeIndex])

  const openMenu = (): void => {
    if (disabled || options.length === 0) return
    setActiveIndex(selectedIndex)
    setOpen(true)
  }

  const close = (refocus: boolean): void => {
    setOpen(false)
    if (refocus) triggerRef.current?.focus()
  }

  const choose = (index: number): void => {
    const option = options[index]
    if (option && option.value !== value) onChange(option.value)
    close(true)
  }

  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      openMenu()
    }
  }

  const onListKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const last = options.length - 1
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        setActiveIndex(i => Math.min(last, i + 1))
        break
      case 'ArrowUp':
        event.preventDefault()
        setActiveIndex(i => Math.max(0, i - 1))
        break
      case 'Home':
        event.preventDefault()
        setActiveIndex(0)
        break
      case 'End':
        event.preventDefault()
        setActiveIndex(last)
        break
      case 'Enter':
      case ' ':
        event.preventDefault()
        choose(activeIndex)
        break
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        close(true)
        break
      case 'Tab':
        close(false)
        break
      default:
        break
    }
  }

  return (
    <Wrap ref={wrapRef} data-menu-open={open ? '' : undefined}>
      <Trigger
        ref={triggerRef}
        id={baseId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={labelId ? undefined : ariaLabel ? `${ariaLabel}: ${current?.label ?? ''}` : undefined}
        aria-labelledby={labelId ? `${labelId} ${valueId}` : undefined}
        $open={open}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={onTriggerKey}
      >
        <TriggerValue id={valueId}>{current?.label ?? ''}</TriggerValue>
        <Chevron aria-hidden viewBox="0 0 12 12" $open={open}>
          <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </Chevron>
      </Trigger>
      {open ? (
        <List
          ref={listRef}
          id={listId}
          role="listbox"
          tabIndex={-1}
          aria-labelledby={labelId}
          aria-label={labelId ? undefined : ariaLabel}
          aria-activedescendant={`${baseId}-opt-${activeIndex}`}
          onKeyDown={onListKey}
        >
          {options.map((option, index) => (
            <Option
              key={option.value}
              id={`${baseId}-opt-${index}`}
              role="option"
              data-index={index}
              aria-selected={option.value === value}
              $active={index === activeIndex}
              $selected={option.value === value}
              onMouseEnter={() => setActiveIndex(index)}
              onMouseDown={event => event.preventDefault()}
              onClick={() => choose(index)}
            >
              <OptionLabel>{option.label}</OptionLabel>
              {option.hint ? <OptionHint>{option.hint}</OptionHint> : null}
            </Option>
          ))}
        </List>
      ) : null}
    </Wrap>
  )
}

const Wrap = styled.div`
  position: relative;
  min-width: 0;
  width: 100%;
`

const Trigger = styled.button<{ $open: boolean }>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  height: 32px;
  padding: 0 8px 0 10px;
  border: 1px solid ${({ $open }) => ($open ? 'var(--p-text)' : 'var(--n-line)')};
  border-radius: 0;
  background: var(--n-sheet);
  color: var(--n-ink);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;

  &:hover:not(:disabled) { border-color: var(--n-strong); }
  &:focus-visible { outline: 2px solid var(--p-text); outline-offset: -1px; }
  &:disabled { background: var(--n-panel); color: var(--n-faint); cursor: default; }

  @media (pointer: coarse), (max-width: 768px) {
    height: 44px;
  }
`

const TriggerValue = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const Chevron = styled.svg<{ $open: boolean }>`
  flex: none;
  width: 12px;
  height: 12px;
  color: var(--n-faint);
  transform: rotate(${({ $open }) => ($open ? '180deg' : '0deg')});
  transition: transform 0.12s ease;
`

const List = styled.div`
  position: absolute;
  z-index: 5;
  top: calc(100% + 2px);
  left: 0;
  right: 0;
  box-sizing: border-box;
  max-height: 240px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 2px 0;
  border: 1px solid var(--n-line);
  border-radius: 0;
  background: var(--n-sheet);
  box-shadow: var(--platform-shadow-md, 0 2px 8px rgb(0 0 0 / 0.14));
  outline: none;
`

const Option = styled.div<{ $active: boolean; $selected: boolean }>`
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1px;
  min-height: 30px;
  padding: 5px 10px;
  border-radius: 0;
  background: ${({ $active, $selected }) =>
    $selected ? 'var(--p-chosen)' : $active ? 'var(--n-hover)' : 'transparent'};
  box-shadow: ${({ $selected }) => ($selected ? 'var(--p-chosen-edge)' : 'none')};
  color: var(--n-ink);
  cursor: pointer;

  @media (pointer: coarse), (max-width: 768px) {
    min-height: 44px;
  }
`

const OptionLabel = styled.span`
  font-size: 13px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const OptionHint = styled.span`
  font-size: 12px;
  color: var(--n-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`
