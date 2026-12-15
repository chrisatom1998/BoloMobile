const appConfig = require('../app.config.js') as (input: { config: Record<string, unknown> }) => {
  plugins: unknown[];
  extra: Record<string, unknown>;
};

function fixture() {
  return {
    plugins: [
      'expo-router',
      ['expo-audio', { microphonePermission: 'Allow Bolo to use your microphone.' }],
      './plugins/with-bolo-app-intents',
      ['expo-widgets', {
        bundleIdentifier: 'com.bolo.hindi.widgets',
        groupIdentifier: 'group.com.bolo.hindi',
        widgets: [{ name: 'BoloPracticeWidget' }],
      }],
    ],
  };
}

describe('Expo app configuration', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.BOLO_APP_IDENTIFIER;
    delete process.env.EAS_BUILD_PROFILE;
    delete process.env.BOLO_PUBLIC_SITE_URL;
    delete process.env.BOLO_API_URL;
    delete process.env.BOLO_LIVE_API_URL;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('derives the default widget identifiers from the default app identifier', () => {
    const { plugins } = appConfig({ config: fixture() });

    expect(plugins.at(-1)).toEqual(['expo-widgets', {
      bundleIdentifier: 'com.bolo.hindi.widgets',
      groupIdentifier: 'group.com.bolo.hindi',
      widgets: [{ name: 'BoloPracticeWidget' }],
    }]);
  });

  it('rederives the widget identifiers when the publisher owns a different domain', () => {
    process.env.BOLO_APP_IDENTIFIER = 'com.acme.speak';

    const { plugins } = appConfig({ config: fixture() });

    expect(plugins.at(-1)).toEqual(['expo-widgets', {
      bundleIdentifier: 'com.acme.speak.widgets',
      groupIdentifier: 'group.com.acme.speak',
      widgets: [{ name: 'BoloPracticeWidget' }],
    }]);
  });

  it('leaves every other plugin entry untouched', () => {
    process.env.BOLO_APP_IDENTIFIER = 'com.acme.speak';

    const { plugins } = appConfig({ config: fixture() });

    expect(plugins.slice(0, 3)).toEqual(fixture().plugins.slice(0, 3));
  });

  it('publishes the deployed public pages and API base by default', () => {
    const { extra } = appConfig({ config: fixture() });

    expect(extra).toMatchObject({
      publicPrivacyUrl: 'https://74e39779183cf78fed.v2.appdeploy.ai/?page=privacy',
      publicSupportUrl: 'https://74e39779183cf78fed.v2.appdeploy.ai/?page=support',
      publicTermsUrl: 'https://74e39779183cf78fed.v2.appdeploy.ai/?page=terms',
      boloApiUrl: 'https://api-v2.appdeploy.ai/app/74e39779183cf78fed',
    });
  });

  it('turns the live voice debug line on for preview builds and off for production', () => {
    delete process.env.EAS_BUILD_PROFILE;
    expect(appConfig({ config: fixture() }).extra).toMatchObject({ liveDiagnostics: true });

    process.env.EAS_BUILD_PROFILE = 'preview';
    expect(appConfig({ config: fixture() }).extra).toMatchObject({ liveDiagnostics: true });

    process.env.EAS_BUILD_PROFILE = 'production';
    process.env.BOLO_EAS_PROJECT_ID = '573b5aad-b676-44aa-8ec4-34b831b6d5ff';
    process.env.BOLO_EXPO_OWNER = 'appdevcmjatom';
    process.env.BOLO_LIVE_API_URL = 'https://live.example.test';
    expect(appConfig({ config: fixture() }).extra).toMatchObject({ liveDiagnostics: false });
  });

  it('rebuilds every public page URL from an overridden public site', () => {
    process.env.BOLO_PUBLIC_SITE_URL = 'https://pages.example.test/';
    process.env.BOLO_API_URL = 'https://api.example.test/app/bolo/';

    const { extra } = appConfig({ config: fixture() });

    expect(extra).toMatchObject({
      publicPrivacyUrl: 'https://pages.example.test/?page=privacy',
      publicSupportUrl: 'https://pages.example.test/?page=support',
      publicTermsUrl: 'https://pages.example.test/?page=terms',
      boloApiUrl: 'https://api.example.test/app/bolo',
    });
  });

  it('refuses public and API URLs that are not HTTPS', () => {
    process.env.BOLO_PUBLIC_SITE_URL = 'http://pages.example.test';
    expect(() => appConfig({ config: fixture() })).toThrow(/BOLO_PUBLIC_SITE_URL must use https/u);

    delete process.env.BOLO_PUBLIC_SITE_URL;
    process.env.BOLO_API_URL = 'http://api.example.test';
    expect(() => appConfig({ config: fixture() })).toThrow(/BOLO_API_URL must use https/u);
  });

  it('refuses a public site URL that is not an absolute URL', () => {
    process.env.BOLO_PUBLIC_SITE_URL = 'pages.example.test';

    expect(() => appConfig({ config: fixture() })).toThrow(/BOLO_PUBLIC_SITE_URL must be an absolute https URL/u);
  });

  it('asks for the microphone with the Asha live-practice explanation', () => {
    const appJson = require('../app.json') as { expo: { plugins: unknown[]; ios: { infoPlist?: Record<string, unknown> } } };
    const plugin = appJson.expo.plugins.find((entry) => Array.isArray(entry) && entry[0] === 'expo-audio') as [string, Record<string, unknown>];
    const expected = "Asha, Bolo's AI Hindi tutor, listens through your microphone during live practice. Audio is sent to Bolo's voice service only while a session is on.";

    expect(plugin[1].microphonePermission).toBe(expected);
    // Nothing in infoPlist may override the plugin's string with older copy.
    expect(appJson.expo.ios.infoPlist?.NSMicrophoneUsageDescription ?? expected).toBe(expected);
  });

  it('gives the speech recognizer the same microphone copy and its own usage string', () => {
    const appJson = require('../app.json') as { expo: { plugins: unknown[] } };
    const find = (name: string) => appJson.expo.plugins.find((entry) => Array.isArray(entry) && entry[0] === name) as [string, Record<string, unknown>];
    const speech = find('expo-speech-recognition');

    // Both plugins write NSMicrophoneUsageDescription, so the strings must be identical.
    expect(speech[1].microphonePermission).toBe(find('expo-audio')[1].microphonePermission);
    expect(speech[1].speechRecognitionPermission).toMatch(/pronunciation/u);
    expect(speech[1].speechRecognitionPermission).toMatch(/Apple/u);
  });

  it('paints the native splash in the theme background so launch is one seamless screen', () => {
    const { lightColors } = require('../src/theme') as { lightColors: { background: string } };
    const appJson = require('../app.json') as { expo: { plugins: unknown[]; splash?: { backgroundColor?: string } } };
    const plugin = appJson.expo.plugins.find((entry) => Array.isArray(entry) && entry[0] === 'expo-splash-screen') as [string, Record<string, unknown>];

    expect(plugin[1].backgroundColor).toBe(lightColors.background);
    // Only the plugin configures the splash; a stray top-level entry would reintroduce a second color.
    expect(appJson.expo.splash).toBeUndefined();
  });

  it('opts iOS into the UIKit scene lifecycle required by the iOS 27 SDK', () => {
    const appJson = require('../app.json') as { expo: { plugins: unknown[] } };
    const plugin = appJson.expo.plugins.find((entry) => Array.isArray(entry) && entry[0] === 'expo-build-properties');

    expect(plugin).toEqual(['expo-build-properties', { ios: { enableSceneSupport: true } }]);
  });

  it('declares the app-owned iOS data collection without tracking', () => {
    const appJson = require('../app.json') as {
      expo: {
        ios: {
          privacyManifests: {
            NSPrivacyTracking: boolean;
            NSPrivacyCollectedDataTypes: {
              NSPrivacyCollectedDataType: string;
              NSPrivacyCollectedDataTypeLinked: boolean;
              NSPrivacyCollectedDataTypeTracking: boolean;
              NSPrivacyCollectedDataTypePurposes: string[];
            }[];
          };
        };
      };
    };
    const manifest = appJson.expo.ios.privacyManifests;
    const expectedTypes = [
      'NSPrivacyCollectedDataTypeOtherUserContent',
      'NSPrivacyCollectedDataTypeAudioData',
      'NSPrivacyCollectedDataTypeDeviceID',
      'NSPrivacyCollectedDataTypeProductInteraction',
    ];

    expect(manifest.NSPrivacyTracking).toBe(false);
    expect(manifest.NSPrivacyCollectedDataTypes).toHaveLength(expectedTypes.length);
    expect(new Set(manifest.NSPrivacyCollectedDataTypes.map((entry) => entry.NSPrivacyCollectedDataType)))
      .toEqual(new Set(expectedTypes));
    for (const entry of manifest.NSPrivacyCollectedDataTypes) {
      expect(entry).toMatchObject({
        NSPrivacyCollectedDataTypeLinked: true,
        NSPrivacyCollectedDataTypeTracking: false,
        NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
      });
    }
  });
});
