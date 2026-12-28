import { fireEvent, render, screen } from '@testing-library/react';
import { expect, jest } from '@jest/globals';

import { DatabaseViewLayout } from '@/application/types';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

jest.mock('@/components/database/components/tabs/DatabaseLayoutIcon', () => ({
  __esModule: true,
  default: () => null,
}));

import AddViewPanel from '@/components/database/components/tabs/AddViewPanel';
import type { AddViewSubmitPayload } from '@/components/database/components/tabs/AddViewPanel';

describe('AddViewPanel', () => {
  const views = [
    {
      viewId: 'view-table',
      name: 'All tasks',
      layout: DatabaseViewLayout.Grid,
    },
    {
      viewId: 'view-board',
      name: 'Status board',
      layout: DatabaseViewLayout.Board,
    },
  ];

  it('creates a named view with the selected layout', () => {
    const onSubmit: (payload: AddViewSubmitPayload) => void = jest.fn();

    render(<AddViewPanel views={views} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByTestId('add-view-name-input'), {
      target: { value: 'My gallery' },
    });
    fireEvent.click(screen.getByTestId('view-layout-option-gallery'));
    fireEvent.click(screen.getByTestId('add-view-submit'));

    expect(onSubmit).toHaveBeenCalledWith({
      layout: DatabaseViewLayout.Gallery,
      name: 'My gallery',
      sourceViewId: undefined,
      copyConfig: false,
    });
  });

  it('copies configuration from an existing view', () => {
    const onSubmit: (payload: AddViewSubmitPayload) => void = jest.fn();

    render(<AddViewPanel views={views} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByTestId('add-view-source-select'), {
      target: { value: 'view-board' },
    });

    expect(screen.getByTestId('view-layout-option-board').getAttribute('aria-checked')).toBe('true');

    fireEvent.change(screen.getByTestId('add-view-name-input'), {
      target: { value: 'Board copy' },
    });
    fireEvent.click(screen.getByTestId('add-view-submit'));

    expect(onSubmit).toHaveBeenCalledWith({
      layout: DatabaseViewLayout.Board,
      name: 'Board copy',
      sourceViewId: 'view-board',
      copyConfig: true,
    });
  });
});
