import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, X } from 'lucide-react';
import { getCreatableSelectState } from '../lib/creatableSelect';

export interface CreatableSelectInputProps {
  id?: string;
  label: string;
  value: string;
  options: readonly string[];
  required?: boolean;
  placeholder?: string;
  disabled?: boolean;
  onChange: (nextValue: string) => void;
}

type InteractiveOption =
  | { kind: 'existing'; value: string }
  | { kind: 'create'; value: string };

export const CreatableSelectInput: React.FC<CreatableSelectInputProps> = ({
  id,
  label,
  value,
  options,
  required = false,
  placeholder,
  disabled = false,
  onChange,
}) => {
  const generatedId = useId();
  const inputId = id ?? `creatable-select-${generatedId}`;
  const listboxId = `${inputId}-listbox`;

  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const { normalizedOptions, filteredOptions, trimmedInput, exactMatch, canCreate } = useMemo(
    () => getCreatableSelectState(options, value),
    [options, value]
  );

  const interactiveOptions = useMemo<InteractiveOption[]>(() => {
    const list: InteractiveOption[] = filteredOptions.map((opt) => ({
      kind: 'existing',
      value: opt,
    }));
    if (canCreate) {
      list.push({ kind: 'create', value: trimmedInput });
    }
    return list;
  }, [filteredOptions, canCreate, trimmedInput]);

  useEffect(() => {
    if (!isOpen) {
      setHighlightedIndex(-1);
      return;
    }
    if (highlightedIndex >= interactiveOptions.length) {
      setHighlightedIndex(interactiveOptions.length > 0 ? interactiveOptions.length - 1 : -1);
    }
  }, [isOpen, interactiveOptions.length, highlightedIndex]);

  useEffect(() => {
    if (!isOpen || highlightedIndex < 0) return;
    optionRefs.current.get(highlightedIndex)?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, highlightedIndex]);

  useEffect(() => {
    if (!isOpen) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setHighlightedIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [isOpen]);

  const optionIdFor = (index: number) => `${inputId}-option-${index}`;
  const activeOptionId =
    isOpen && highlightedIndex >= 0 && highlightedIndex < interactiveOptions.length
      ? optionIdFor(highlightedIndex)
      : undefined;

  const selectOption = (nextValue: string) => {
    onChange(nextValue);
    setIsOpen(false);
    setHighlightedIndex(-1);
  };

  const handleClear = () => {
    if (disabled) return;
    onChange('');
    setIsOpen(true);
    setHighlightedIndex(-1);
    inputRef.current?.focus();
  };

  const handleToggle = () => {
    if (disabled) return;
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        inputRef.current?.focus();
      } else {
        setHighlightedIndex(-1);
      }
      return next;
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(interactiveOptions.length > 0 ? 0 : -1);
      } else if (interactiveOptions.length > 0) {
        setHighlightedIndex((prev) =>
          prev < 0 || prev >= interactiveOptions.length - 1 ? 0 : prev + 1
        );
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(interactiveOptions.length > 0 ? interactiveOptions.length - 1 : -1);
      } else if (interactiveOptions.length > 0) {
        setHighlightedIndex((prev) =>
          prev <= 0 ? interactiveOptions.length - 1 : prev - 1
        );
      }
      return;
    }

    if (e.key === 'Enter') {
      if (isOpen && highlightedIndex >= 0 && highlightedIndex < interactiveOptions.length) {
        e.preventDefault();
        selectOption(interactiveOptions[highlightedIndex].value);
      }
      return;
    }

    if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        e.stopPropagation();
        setIsOpen(false);
        setHighlightedIndex(-1);
      }
      return;
    }

    if (e.key === 'Tab' && isOpen) {
      setIsOpen(false);
      setHighlightedIndex(-1);
    }
  };

  const showClear = value.length > 0 && !disabled;

  return (
    <div ref={rootRef} className="relative">
      <div className="relative">
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen && !disabled}
          aria-controls={listboxId}
          aria-activedescendant={activeOptionId}
          autoComplete="off"
          value={value}
          required={required}
          disabled={disabled}
          placeholder={placeholder ?? `Select or type ${label.toLowerCase()}...`}
          onFocus={() => {
            if (!disabled) setIsOpen(true);
          }}
          onClick={() => {
            if (!disabled) setIsOpen(true);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            if (!disabled) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className={`w-full pl-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white disabled:opacity-60 disabled:cursor-not-allowed transition-colors ${
            showClear ? 'pr-16' : 'pr-9'
          }`}
        />

        <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
          {showClear && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleClear}
              aria-label={`Clear ${label}`}
              className="p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/70 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleToggle}
            aria-label={isOpen ? `Close ${label} options` : `Open ${label} options`}
            className="p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/70 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-150 ${
                isOpen && !disabled ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>
      </div>

      {isOpen && !disabled && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={`${label} options`}
          className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white border border-stone-200 rounded-xl shadow-lg max-h-56 overflow-y-auto py-1"
        >
          {normalizedOptions.length === 0 && !canCreate ? (
            <div className="px-3.5 py-2.5 text-xs text-stone-400">
              No existing {label.toLowerCase()} values yet — type to add one.
            </div>
          ) : (
            interactiveOptions.map((opt, idx) => {
              const isHighlighted = idx === highlightedIndex;
              if (opt.kind === 'create') {
                return (
                  <div
                    key="__create__"
                    className={
                      filteredOptions.length > 0 ? 'mt-1 pt-1 border-t border-stone-100' : ''
                    }
                  >
                    <button
                      ref={(el) => {
                        if (el) optionRefs.current.set(idx, el);
                        else optionRefs.current.delete(idx);
                      }}
                      id={optionIdFor(idx)}
                      type="button"
                      role="option"
                      aria-selected={false}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => selectOption(opt.value)}
                      className={`w-full px-3.5 py-2 text-left text-sm flex items-center gap-2 transition-colors cursor-pointer ${
                        isHighlighted
                          ? 'bg-amber-50 text-amber-900 font-semibold'
                          : 'text-amber-800 hover:bg-amber-50/80 font-medium'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                      <span className="truncate">{`Add "${opt.value}"`}</span>
                    </button>
                  </div>
                );
              }

              const isSelected =
                exactMatch !== null && opt.value.toLowerCase() === exactMatch.toLowerCase();

              return (
                <button
                  key={opt.value}
                  ref={(el) => {
                    if (el) optionRefs.current.set(idx, el);
                    else optionRefs.current.delete(idx);
                  }}
                  id={optionIdFor(idx)}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => selectOption(opt.value)}
                  className={`w-full px-3.5 py-2 text-left text-sm flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isHighlighted
                      ? 'bg-stone-100 text-stone-900'
                      : 'text-stone-700 hover:bg-stone-50'
                  } ${isSelected ? 'font-semibold text-stone-900' : ''}`}
                >
                  <span className="truncate">{opt.value}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-stone-900" />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
