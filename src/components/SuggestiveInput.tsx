import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check, Plus } from 'lucide-react';

interface SuggestiveInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (val: string) => void;
  options: string[];
  placeholder?: string;
  defaultValue?: string;
}

export const SuggestiveInput: React.FC<SuggestiveInputProps> = ({
  id,
  label,
  value,
  onChange,
  options,
  placeholder = 'Select or type new...',
  defaultValue,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState(value || defaultValue || '');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredOptions = options.filter((opt) =>
    opt.toLowerCase().includes(query.toLowerCase())
  );

  const isExactMatch = options.some(
    (opt) => opt.toLowerCase() === query.trim().toLowerCase()
  );

  const handleSelect = (opt: string) => {
    setQuery(opt);
    onChange(opt);
    setIsOpen(false);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setQuery(val);
    onChange(val);
    setIsOpen(true);
  };

  return (
    <div className="relative w-full" ref={containerRef} id={`container-${id}`}>
      <label htmlFor={id} className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
        {label}
      </label>
      <div className="relative flex items-center">
        <input
          id={id}
          type="text"
          value={query}
          onChange={handleInputChange}
          onFocus={() => setIsOpen(true)}
          placeholder={placeholder}
          className="w-full pl-3 pr-9 py-2 text-sm bg-stone-50 border border-stone-300 rounded-lg text-stone-900 focus:outline-none focus:ring-2 focus:ring-stone-800 focus:bg-white transition-colors"
        />
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="absolute right-2 p-1 text-stone-400 hover:text-stone-700 rounded-md"
          tabIndex={-1}
        >
          <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {isOpen && (
        <div className="absolute z-50 mt-1 w-full max-h-52 overflow-y-auto bg-white border border-stone-200 rounded-lg shadow-lg py-1 text-sm">
          {filteredOptions.length > 0 ? (
            filteredOptions.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => handleSelect(opt)}
                className={`w-full text-left px-3 py-2 flex items-center justify-between hover:bg-stone-100 transition-colors ${
                  value.toLowerCase() === opt.toLowerCase() ? 'font-semibold text-amber-900 bg-amber-50/60' : 'text-stone-800'
                }`}
              >
                <span>{opt}</span>
                {value.toLowerCase() === opt.toLowerCase() && <Check className="w-4 h-4 text-amber-700" />}
              </button>
            ))
          ) : null}

          {/* If the typed query is new, show option to add it */}
          {query.trim() && !isExactMatch && (
            <button
              type="button"
              onClick={() => handleSelect(query.trim())}
              className="w-full text-left px-3 py-2 flex items-center gap-2 text-amber-800 bg-amber-50/80 hover:bg-amber-100/80 border-t border-stone-100 font-medium transition-colors"
            >
              <Plus className="w-4 h-4 text-amber-700" />
              <span>Add new: &ldquo;<strong>{query.trim()}</strong>&rdquo;</span>
            </button>
          )}

          {filteredOptions.length === 0 && !query.trim() && (
            <div className="px-3 py-2 text-stone-400 text-xs italic">
              No options available. Type to create new.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
