import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';

let mockSafeAreaInsets = { bottom: 0, left: 0, right: 0, top: 0 };

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockSafeAreaInsets,
}));

jest.mock('lucide-react-native', () => ({
  ExternalLink: () => null,
  MapPin: () => null,
}));

jest.mock('@/lib/app-alert', () => ({
  showAppAlert: jest.fn(),
}));

jest.mock('@/lib/public-pages', () => ({
  openPublicPage: jest.fn(async () => undefined),
}));

import PrivacyScreen from '../src/app/privacy';
import { showAppAlert } from '../src/lib/app-alert';
import { openPublicPage } from '../src/lib/public-pages';

const openPublicPageMock = openPublicPage as jest.MockedFunction<typeof openPublicPage>;
const showAppAlertMock = showAppAlert as jest.MockedFunction<typeof showAppAlert>;

describe('privacy rendered UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSafeAreaInsets = { bottom: 0, left: 0, right: 0, top: 0 };
    openPublicPageMock.mockResolvedValue();
  });

  it('renders the complete privacy summary with accessible public links', async () => {
    const view = await render(<PrivacyScreen />);

    for (const heading of [
      'Data stored on your device',
      'Data processed for AI coaching',
      'Reports and retention',
      'Microphone behavior',
      'Delete data or withdraw consent',
      'Children',
      'Service providers and international processing',
    ]) {
      expect(view.getByText(heading)).toBeTruthy();
    }

    const privacy = view.getByRole('link', { name: 'Public Privacy Policy' });
    const support = view.getByRole('link', { name: 'Support and privacy requests' });
    const terms = view.getByRole('link', { name: 'Terms of Use' });
    for (const link of [privacy, support, terms]) {
      expect(StyleSheet.flatten(link.props.style).minHeight).toBeGreaterThanOrEqual(44);
      await fireEvent.press(link);
    }

    expect(openPublicPageMock.mock.calls).toEqual([
      ['privacy'],
      ['support'],
      ['terms'],
    ]);
  });

  it('surfaces a public-policy navigation failure as an app alert', async () => {
    openPublicPageMock.mockRejectedValueOnce(new Error('No network connection.'));
    const view = await render(<PrivacyScreen />);

    await fireEvent.press(view.getByRole('link', { name: 'Public Privacy Policy' }));

    await waitFor(() => expect(showAppAlertMock).toHaveBeenCalledWith(
      'Could not open Privacy Policy',
      'No network connection.',
    ));
  });

  it('discloses offline deletion behavior truthfully when Bolo cannot reach its server', async () => {
    const view = await render(<PrivacyScreen />);

    expect(view.getByText(/If Bolo cannot reach its server, local data is still cleared and the identifier is replaced/u)).toBeTruthy();
    expect(view.queryByText(/Bolo keeps the current identifier if deletion fails/u)).toBeNull();
  });

  it('adds Android bottom safe-area inset to the Privacy scroll view', async () => {
    const originalOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    mockSafeAreaInsets = { bottom: 48, left: 0, right: 0, top: 0 };
    try {
      const view = await render(<PrivacyScreen />);
      expect(view.getByText(/Android speech recognition/u)).toBeTruthy();
      expect(view.queryByText(/iOS speech recognition/u)).toBeNull();
      expect(StyleSheet.flatten(view.getByTestId('privacy-scroll').props.contentContainerStyle).paddingBottom).toBe(80);
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
    }
  });

});
