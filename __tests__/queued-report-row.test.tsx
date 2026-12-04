import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

const mockFlag = jest.fn((_props: { color: string; size: number }) => null);

jest.mock('lucide-react-native', () => ({
  Flag: (props: { color: string; size: number }) => {
    mockFlag(props);
    return null;
  },
}));

import { QueuedReportRow } from '../src/components/queued-report-row';
import type { OutboxEntry } from '../src/lib/sync-outbox';
import { lightColors } from '../src/theme';

const failedEntry: OutboxEntry = {
  attempts: 3,
  createdAt: '2026-12-01T10:00:00.000Z',
  id: 'report-1',
  kind: 'report_message',
  lastError: 'Server timed out.',
  nextAttemptAt: '2026-12-01T10:05:00.000Z',
  payload: {
    message: 'नमस्ते, मैं आपकी मदद कर सकती हूँ।',
    reason: 'incorrect_or_misleading',
  },
  state: 'failed',
};

describe('QueuedReportRow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses high-contrast danger ink on light surfaces and keeps actions focusable for screen readers', async () => {
    const onRetry = jest.fn();
    const onDiscard = jest.fn();
    const view = await render(
      <QueuedReportRow entry={failedEntry} onDiscard={onDiscard} onRetry={onRetry} tone="light" />,
    );

    const row = view.getByTestId('queued-report-row');
    expect(row.props.accessible).toBeUndefined();

    expect(mockFlag).toHaveBeenCalledWith(expect.objectContaining({ color: lightColors.danger }));
    const status = view.getByText('Couldn’t send. Server timed out.');
    expect(StyleSheet.flatten(status.props.style).color).toBe(lightColors.danger);
    expect(status.props.accessibilityLabel).toBe('Report status: Couldn’t send. Server timed out.');

    const excerpt = view.getByText(failedEntry.payload.message);
    expect(excerpt.props.accessibilityLabel).toBe(`Queued report: ${failedEntry.payload.message}`);

    const retry = view.getByRole('button', { name: `Retry report: ${failedEntry.payload.message}` });
    const discard = view.getByRole('button', { name: `Discard report: ${failedEntry.payload.message}` });
    await fireEvent.press(retry);
    await fireEvent.press(discard);

    expect(onRetry).toHaveBeenCalledWith('report-1');
    expect(onDiscard).toHaveBeenCalledWith('report-1');
  });

  it('keeps soft danger ink on dark surfaces for contrast against nightSurface', async () => {
    const view = await render(
      <QueuedReportRow entry={failedEntry} onDiscard={jest.fn()} onRetry={jest.fn()} tone="dark" />,
    );

    expect(mockFlag).toHaveBeenCalledWith(expect.objectContaining({ color: lightColors.dangerSoft }));
    const status = view.getByText('Couldn’t send. Server timed out.');
    expect(StyleSheet.flatten(status.props.style).color).toBe(lightColors.dangerSoft);
  });
});
