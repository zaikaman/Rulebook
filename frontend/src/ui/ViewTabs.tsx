import type { ReactNode } from 'react';

import { cx } from './classNames.js';

export interface ViewTabOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly count?: number;
  readonly icon?: ReactNode;
  readonly disabled?: boolean;
}

export interface ViewTabsProps<Value extends string> {
  readonly label: string;
  readonly options: readonly ViewTabOption<Value>[];
  readonly value: Value;
  readonly onChange: (value: Value) => void;
  readonly aside?: ReactNode;
  readonly disabled?: boolean;
  readonly className?: string;
}

/** Flush horizontal collection switcher for changing between mutually exclusive views. */
export function ViewTabs<Value extends string>({
  label,
  options,
  value,
  onChange,
  aside,
  disabled = false,
  className,
}: ViewTabsProps<Value>) {
  return (
    <div className={cx('rb-view-tabs', className)}>
      <div className="rb-view-tabs-list" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className="rb-view-tab"
            disabled={disabled || option.disabled}
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
          >
            {option.icon ? (
              <span className="rb-view-tab-icon" aria-hidden="true">
                {option.icon}
              </span>
            ) : null}
            <span>{option.label}</span>
            {option.count !== undefined ? (
              <span className="rb-view-tab-count">{option.count}</span>
            ) : null}
          </button>
        ))}
      </div>
      {aside ? <div className="rb-view-tabs-aside">{aside}</div> : null}
    </div>
  );
}
