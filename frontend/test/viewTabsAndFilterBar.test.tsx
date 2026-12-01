import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Button, FilterBar, FilterGroup, ViewTabs } from '../src/ui/index.js';

describe('ViewTabs', () => {
  it('renders collection tabs with counts, active state, aside, and change handling', () => {
    const onChange = vi.fn();
    render(
      <ViewTabs
        label="Workflow collection"
        options={[
          { value: 'current', label: 'Current', count: 3 },
          { value: 'archived', label: 'Archived' },
        ]}
        value="current"
        aside="Run history stays available"
        onChange={onChange}
      />,
    );

    const group = screen.getByRole('group', { name: 'Workflow collection' });
    const current = within(group).getByRole('button', { name: /Current/ });
    const archived = within(group).getByRole('button', { name: 'Archived' });

    expect(current).toHaveAttribute('aria-pressed', 'true');
    expect(within(current).getByText('3')).toBeInTheDocument();
    expect(archived).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Run history stays available')).toBeInTheDocument();

    fireEvent.click(archived);
    expect(onChange).toHaveBeenCalledWith('archived');
  });
});

describe('FilterBar and FilterGroup', () => {
  it('supports distinct accessible ariaLabel, defaultValue state, and aside actions', () => {
    const onChange = vi.fn();
    const onReset = vi.fn();
    render(
      <FilterBar
        aside={
          <Button variant="quiet" onClick={onReset}>
            Reset filters
          </Button>
        }
      >
        <FilterGroup
          label="Status"
          ariaLabel="Filter runs"
          options={[
            { value: 'all', label: 'All' },
            { value: 'pending', label: 'Pending' },
            { value: 'confirmed', label: 'Confirmed' },
          ]}
          value="pending"
          defaultValue="all"
          onChange={onChange}
        />
      </FilterBar>,
    );

    const group = screen.getByRole('group', { name: 'Filter runs' });
    expect(group.closest('.rb-filter-group')).toHaveAttribute('data-filtered', 'true');
    expect(within(group).getByRole('button', { name: 'All' })).toHaveAttribute(
      'data-default',
      'true',
    );
    expect(within(group).getByRole('button', { name: 'Pending' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.click(within(group).getByRole('button', { name: 'Confirmed' }));
    expect(onChange).toHaveBeenCalledWith('confirmed');

    fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
