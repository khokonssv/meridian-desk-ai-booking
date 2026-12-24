import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface ClinicSelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  disabled?: boolean;
}

export interface ClinicSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: ClinicSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  align?: 'left' | 'right';
  searchable?: boolean;
  searchPlaceholder?: string;
  icon?: ReactNode;
  hasError?: boolean;
  tabular?: boolean;
  className?: string;
  menuClassName?: string;
}

export function ClinicSelect({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select an option…',
  disabled = false,
  size = 'md',
  align = 'left',
  searchable = false,
  searchPlaceholder = 'Search…',
  icon,
  hasError = false,
  tabular = false,
  className = '',
  menuClassName = '',
}: ClinicSelectProps) {
  const [open, setOpen] = useState(false);
  const [openAbove, setOpenAbove] = useState(false);
  const [alignRight, setAlignRight] = useState(align === 'right');
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value],
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.description && opt.description.toLowerCase().includes(q)) ||
        (opt.badge && opt.badge.toLowerCase().includes(q)),
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (searchable && searchRef.current) {
      searchRef.current.focus();
    }
    const selIdx = filteredOptions.findIndex((o) => o.value === value && !o.disabled);
    setHighlightedIndex(selIdx >= 0 ? selIdx : filteredOptions.findIndex((o) => !o.disabled));
  }, [open, searchable]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || highlightedIndex < 0 || !listRef.current) return;
    const item = listRef.current.querySelector<HTMLButtonElement>(
      `[data-opt-idx="${highlightedIndex}"]`,
    );
    item?.scrollIntoView({ block: 'nearest' });
  }, [open, highlightedIndex]);

  function toggleMenu() {
    if (disabled) return;
    if (!open && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      setOpenAbove(spaceBelow < 260 && spaceAbove > spaceBelow);

      const minMenuWidth = Math.max(rect.width, 220);
      if (align === 'right') {
        setAlignRight(rect.right >= minMenuWidth);
      } else {
        setAlignRight(rect.left + minMenuWidth > window.innerWidth - 16 && rect.right >= minMenuWidth);
      }
    }
    setOpen((prev) => !prev);
  }

  function commitSelection(opt: ClinicSelectOption) {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleMenu();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      let next = highlightedIndex + 1;
      while (next < filteredOptions.length && filteredOptions[next].disabled) next += 1;
      if (next < filteredOptions.length) setHighlightedIndex(next);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      let prev = highlightedIndex - 1;
      while (prev >= 0 && filteredOptions[prev].disabled) prev -= 1;
      if (prev >= 0) setHighlightedIndex(prev);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredOptions[highlightedIndex];
      if (target && !target.disabled) commitSelection(target);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggleMenu}
        onKeyDown={handleKeyDown}
        className={`w-full flex items-center justify-between gap-2 border rounded-xl bg-white text-left transition-all cursor-pointer disabled:bg-[#FAF9F5] disabled:text-[#8A999D] disabled:border-[#E4E9E5] disabled:cursor-not-allowed ${
          size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2.5 text-sm'
        } ${
          open
            ? 'border-[#164E52] ring-2 ring-[#164E52]/15 text-[#103B3E]'
            : hasError
              ? 'border-red-400 text-[#103B3E] hover:border-red-500'
              : 'border-[#DDE4DF] text-[#103B3E] hover:border-[#B9C8C0]'
        }`}
      >
        <span className="inline-flex items-center gap-2 min-w-0 flex-1">
          {icon ? <span className="shrink-0 text-[#596B70]">{icon}</span> : null}
          <span
            className={`truncate ${tabular ? 'tabular-nums' : ''} ${
              selectedOption ? 'text-[#103B3E] font-medium' : 'text-[#8A999D]'
            }`}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`shrink-0 text-[#596B70] transition-transform duration-150 ${
            size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'
          } ${open ? 'rotate-180 text-[#164E52]' : ''}`}
        />
      </button>

      {open ? (
        <div
          className={`absolute z-50 min-w-full w-max max-w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-[#E4E9E5] bg-white shadow-[0_18px_45px_-16px_rgba(16,59,62,0.24)] overflow-hidden ${
            openAbove ? 'bottom-full mb-2' : 'top-full mt-2'
          } ${alignRight ? 'right-0' : 'left-0'} ${menuClassName}`}
        >
          {searchable ? (
            <div className="p-2 border-b border-[#E4E9E5] bg-[#FAF9F5]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#596B70] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setHighlightedIndex(0);
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder={searchPlaceholder}
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs text-[#103B3E] placeholder:text-[#8A999D] bg-white border border-[#DDE4DF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#164E52]/15 focus:border-[#164E52]"
                />
              </div>
            </div>
          ) : null}

          <div
            ref={listRef}
            role="listbox"
            className="max-h-60 overflow-y-auto p-1.5 space-y-0.5"
          >
            {filteredOptions.length === 0 ? (
              <p className="px-3 py-5 text-center text-xs text-[#596B70]">
                No matching options
              </p>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={opt.value}
                    data-opt-idx={idx}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseEnter={() => {
                      if (!opt.disabled) setHighlightedIndex(idx);
                    }}
                    onClick={() => commitSelection(opt)}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left transition-colors ${
                      opt.disabled
                        ? 'opacity-45 cursor-not-allowed'
                        : isSelected
                          ? 'bg-[#DCEAE3]/55 text-[#103B3E] cursor-pointer'
                          : isHighlighted
                            ? 'bg-[#FAF9F5] text-[#103B3E] cursor-pointer'
                            : 'text-[#3D4F54] hover:bg-[#FAF9F5] cursor-pointer'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className={`${size === 'sm' ? 'text-xs' : 'text-sm'} leading-snug truncate ${
                          tabular ? 'tabular-nums' : ''
                        } ${isSelected ? 'font-semibold text-[#103B3E]' : 'font-medium'}`}
                      >
                        {opt.label}
                      </p>
                      {opt.description ? (
                        <p className="text-[11px] text-[#596B70] truncate mt-0.5">
                          {opt.description}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {opt.badge ? (
                        <span className="text-[11px] text-[#596B70] tabular-nums">
                          {opt.badge}
                        </span>
                      ) : null}
                      {isSelected ? (
                        <span className="w-4.5 h-4.5 rounded-full bg-[#164E52] text-white flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3" strokeWidth={2.5} />
                        </span>
                      ) : (
                        <span className="w-4.5 h-4.5 shrink-0" />
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
