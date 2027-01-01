const { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('fs') as {
  readFileSync: (path: string, encoding: 'utf8') => string;
  mkdtempSync: (prefix: string) => string;
  mkdirSync: (path: string, options: { recursive: boolean }) => void;
  writeFileSync: (path: string, data: string, encoding: 'utf8') => void;
  rmSync: (path: string, options: { recursive: boolean; force: boolean }) => void;
};
const { tmpdir } = require('os') as { tmpdir: () => string };
const { resolve } = require('path') as {
  resolve: (...paths: string[]) => string;
};
const { spawnSync } = require('child_process') as {
  spawnSync: (
    command: string,
    args: string[],
    options: { cwd: string; encoding: 'utf8'; env?: NodeJS.ProcessEnv },
  ) => { status: number | null; stderr: string; stdout: string };
};

const root = process.cwd();

function read(path: string) {
  return readFileSync(resolve(root, path), 'utf8').replace(/\r\n/gu, '\n');
}

function matchingBlock(source: string, start: string, end?: string) {
  const startIndex = source.indexOf(start);
  if (startIndex < 0) throw new Error(`Missing block start: ${start}`);
  if (!end) return source.slice(startIndex);
  const endIndex = source.indexOf(end, startIndex + start.length);
  if (endIndex < 0) throw new Error(`Missing block end: ${end}`);
  return source.slice(startIndex, endIndex);
}

describe('CI supply-chain controls', () => {
  const workflowPaths = [
    '.github/workflows/ci.yml',
    '.github/workflows/release-ios.yml',
    '.github/workflows/codeql.yml',
  ];

  test.each(workflowPaths)('%s pins every GitHub Action to an immutable commit', (path) => {
    const workflow = read(path);
    const uses = [...workflow.matchAll(/^\s+(?:-\s+)?uses:\s+([^\s#]+)(?:\s+#\s+(.+))?$/gmu)];

    expect(uses.length).toBeGreaterThan(0);
    for (const match of uses) {
      const reference = match[1];
      const annotation = match[2];
      expect(reference).toMatch(/^[^@\s]+@[0-9a-f]{40}$/u);
      expect(annotation).toMatch(/^v\d/u);
    }
  });

  test('verifies the published Maestro 2.8.0 SHA-256 before extraction', () => {
    const workflow = read('.github/workflows/ci.yml');

    expect(workflow).toContain('MAESTRO_SHA256: b3e561161904fb391875ca5834d5b22cf0b01c052dd1b408ad83e30d8f8951b3');
    expect(workflow).toContain("--proto '=https'");
    expect(workflow).toContain("--proto-redir '=https'");
    expect(workflow).toMatch(/shasum -a 256 --check/u);
    expect(workflow.indexOf('shasum -a 256 --check')).toBeLessThan(workflow.indexOf('unzip -q'));
  });

  test('pins Expo Doctor in the lockfile and never resolves a moving version in CI', () => {
    const manifest = JSON.parse(read('package.json')) as {
      devDependencies: Record<string, string>;
    };
    const lockfile = JSON.parse(read('package-lock.json')) as {
      packages: Record<string, { devDependencies?: Record<string, string> }>;
    };
    const ciWorkflow = read('.github/workflows/ci.yml');
    const releaseWorkflow = read('.github/workflows/release-ios.yml');

    expect(manifest.devDependencies['expo-doctor']).toBe('1.20.2');
    expect(lockfile.packages['']?.devDependencies?.['expo-doctor']).toBe('1.20.2');
    expect(ciWorkflow).toContain('npx --no-install expo-doctor');
    expect(releaseWorkflow).toContain('npx --no-install expo-doctor');
    expect(ciWorkflow).not.toContain('expo-doctor@latest');
  });
});

describe('fail-closed merge verification', () => {
  const ciWorkflow = read('.github/workflows/ci.yml');
  const requiredChecks = matchingBlock(ciWorkflow, '  required-checks:');
  const jobs = [
    'dependency-audit',
    'verify',
    'website',
    'expo-doctor',
    'ios-prebuild',
    'production-config',
    'ios-native-build',
    'maestro-smoke',
    'security',
  ];

  test('runs website compatibility checks for the changed website dependency tree', () => {
    const websiteJob = matchingBlock(ciWorkflow, '  website:', '  expo-doctor:');

    expect(websiteJob).toContain('cache-dependency-path: website/package-lock.json');
    expect(websiteJob).toContain('npm ci --prefix website');
    expect(websiteJob).toContain('npm run lint --prefix website');
    expect(websiteJob).toContain('npm test --prefix website');
  });

  test.each([
    ['verify', 'website'],
    ['production-config', 'ios-native-build'],
  ])('provides an explicit non-deployed Live URL fixture for the %s static checks', (job, nextJob) => {
    const jobSource = matchingBlock(ciWorkflow, `  ${job}:`, `  ${nextJob}:`);

    expect(jobSource).toContain('BOLO_LIVE_API_URL: https://live.example.test');
  });

  test('starts the native build immediately and keeps it fast', () => {
    const nativeJob = matchingBlock(ciWorkflow, '  ios-native-build:', '  maestro-smoke:');

    expect(nativeJob).not.toMatch(/^    needs:/m);
    expect(nativeJob).toContain('C_COMPILER_LAUNCHER="$CCACHE_BIN"');
    expect(nativeJob).not.toContain('USE_CCACHE');
    expect(nativeJob).toContain('actions/cache/restore@');
    expect(nativeJob).toContain('actions/cache/save@');
    expect(nativeJob).toContain('ARCHS=arm64');
    expect(requiredChecks).toContain("needs['ios-native-build'].result");
  });

  test('restores static validation of every committed Maestro flow', () => {
    const manifest = JSON.parse(read('package.json')) as {
      scripts: Record<string, string>;
    };

    expect(manifest.scripts.verify).toContain('npm run e2e:validate');
  });

  test('scrolls to visible smoke targets without requiring bottom rows to be centered', () => {
    const smoke = read('.maestro/flows/00-ci-smoke.yaml');
    const scrolls = [...smoke.matchAll(/^- scrollUntilVisible:\n((?: {4,}[^\n]+\n?)*)/gmu)]
      .map((match) => match[1]);

    expect(scrolls).toHaveLength(3);
    for (const scroll of scrolls) {
      expect(scroll).toContain('direction: DOWN');
      expect(scroll).toContain('speed: 60');
      expect(scroll).toContain('visibilityPercentage: 80');
      expect(scroll).toContain('centerElement: false');
      expect(scroll).toContain('timeout: 45000');
    }
  });

  test('keeps the smoke consent selector aligned with the live screen heading', () => {
    const screen = read('src/app/(tabs)/live.tsx');
    const heading = screen.match(/title=\{activeMode === 'chat' \? '([^']+)' : 'Before your first live conversation'\}/u)?.[1];
    const action = screen.match(/actionLabel=\{activeMode === 'chat' \? '([^']+)' : 'Enable live practice'\}/u)?.[1];
    expect(heading).toBeDefined();
    expect(action).toBeDefined();
    const smoke = read('.maestro/flows/00-ci-smoke.yaml');
    expect(smoke).toContain('text: "Type to Asha"');
    expect(smoke).toContain('- tapOn: "Type to Asha"');
    expect(smoke).toContain('- assertVisible: ".*Greet me like a neighbor and tell me your name.*"');
    expect(smoke).toContain(`- assertVisible: "${heading}"`);
    expect(smoke).toContain(`- assertVisible: "${action}"`);
  });

  test('configures the internal preview with the deployed public live endpoint', () => {
    const eas = JSON.parse(read('eas.json'));
    expect(eas.build.preview.distribution).toBe('internal');
    expect(eas.build.preview.env?.BOLO_LIVE_API_URL).toBe('https://api-v2.appdeploy.ai/app/74e39779183cf78fed');
  });

  test('always aggregates every merge job and rejects non-success results', () => {
    expect(requiredChecks).toContain('if: always()');
    for (const job of jobs) {
      expect(requiredChecks).toContain(`      - ${job}\n`);
      expect(requiredChecks).toContain(`needs['${job}'].result`);
      expect(requiredChecks).toContain(`${job}=$${job.replace(/-/gu, '_').toUpperCase()}_RESULT`);
    }
    expect(requiredChecks).toContain('if [[ "$result" != "success" ]]');
  });

  test.each([
    ['success', 0],
    ['failure', 1],
    ['skipped', 1],
    ['cancelled', 1],
  ])('runs the aggregate gate with dependency-audit=%s and exits %i', (auditResult, expectedStatus) => {
    const script = matchingBlock(requiredChecks, '        run: |\n')
      .slice('        run: |\n'.length)
      .replace(/^ {10}/gmu, '');
    const results = Object.fromEntries(jobs.map((job) => [
      `${job.replace(/-/gu, '_').toUpperCase()}_RESULT`,
      'success',
    ]));
    const result = spawnSync('bash', ['-c', script], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, ...results, DEPENDENCY_AUDIT_RESULT: String(auditResult) },
    });

    expect(result.stderr).toBe('');
    expect(result.status).toBe(expectedStatus);
    if (expectedStatus !== 0) {
      expect(result.stdout).toContain(`Merge check dependency-audit completed with result ${auditResult}.`);
    }
  });

  test('bounds iOS driver startup and uploads diagnostics even before a flow starts', () => {
    const smokeJob = matchingBlock(ciWorkflow, '  maestro-smoke:', '  security:');
    const smokeStep = matchingBlock(smokeJob, '      - name: Run the dedicated iOS smoke flow', '      - if: always()');
    const artifactStep = matchingBlock(smokeJob, '      - if: always()', '      - name: Remove simulator');

    expect(smokeJob).toContain('MAESTRO_DRIVER_STARTUP_TIMEOUT: 300000');
    expect(smokeJob).toContain('timeout-minutes: 30');
    expect(smokeJob).toContain('com.apple.CoreSimulator.SimRuntime.iOS-26-5');
    expect(smokeJob).not.toContain('sort_by(.version');
    expect(smokeStep).toContain('timeout-minutes: 22');
    expect(smokeStep).toContain('--debug-output maestro-artifacts/driver-logs');
    expect(smokeStep).toContain('rebooting the simulator and retrying once');
    expect(smokeStep).toContain('GITHUB_STEP_SUMMARY');
    expect(smokeStep).toContain('maestro-attempt-1');
    expect(smokeStep).not.toContain('trap ');
    expect(smokeStep).not.toContain('cp ');
    expect(smokeStep.trimEnd().endsWith('smoke')).toBe(true);
    expect(artifactStep).toContain('maestro-artifacts');
    expect(artifactStep).toContain('maestro-attempt-1');
    expect(smokeStep).not.toContain('continue-on-error');
  });
});

describe('Maestro flow validation across checkout line endings', () => {
  test.each(['\n', '\r\n'])('validates flows and subflows with %j line endings', (newline) => {
    const result = validateFixture(newline);

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Validated 5 Maestro device-flow definitions and 1 subflows');
  });

  test.each(['flows/0.yaml', 'subflows/helper.yaml'])('rejects a wrong bundle identifier in CRLF %s', (invalidFile) => {
    const result = validateFixture('\r\n', invalidFile);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${invalidFile} does not target the Bolo bundle identifier (com.bolo.hindi).`);
  });

  test('rejects optional simulator voice assertions', () => {
    const result = validateFixture('\n', undefined, true);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Simulator limitation assertions must not be conditional.');
  });

  function validateFixture(newline: string, invalidFile?: string, optionalVoice = false) {
    const fixtureRoot = mkdtempSync(resolve(tmpdir(), 'bolo-maestro-validation-'));
    const commands = [
      '- launchApp:',
      '    clearState: true',
      '- runFlow: ../subflows/quick-tour.yaml',
      '- tapOn:',
      '    id: "settings-tour"',
      '- stopApp',
      '- assertVisible:',
      '    id: "scene-completion-title"',
      '- assertVisible: "Turn 2 of [0-9]+"',
      '- assertVisible: "Enable live practice"',
      '- setPermissions:',
      '    permissions:',
      '      microphone: deny',
      '- pressKey: Home',
      '- assertVisible: "चीनी कम, कृपया।"',
      '- assertVisible: "Delete my Bolo data"',
      '- setAirplaneMode: enabled',
    ];
    try {
      mkdirSync(resolve(fixtureRoot, '.maestro/flows'), { recursive: true });
      mkdirSync(resolve(fixtureRoot, '.maestro/subflows'), { recursive: true });
      const files = ['flows/0.yaml', 'flows/1.yaml', 'flows/2.yaml', 'flows/3.yaml', 'flows/06-simulator-voice-unsupported.yaml', 'subflows/helper.yaml'];
      for (const file of files) {
        const appId = file === invalidFile ? 'com.other.app' : 'com.bolo.hindi';
        const body = file === 'flows/0.yaml' ? commands : file === 'flows/06-simulator-voice-unsupported.yaml' ? [...(optionalVoice ? ['- runFlow:', '    when:', '      visible: "Asha is listening"'] : []), '- extendedWaitUntil:', '    visible: "Live voice requires a physical iPhone.*"'] : ['- stopApp'];
        writeFileSync(resolve(fixtureRoot, '.maestro', file), [`appId: ${appId}`, '---', ...body, ''].join(newline), 'utf8');
      }
      for (const file of ['.eas/workflows/nightly-maestro.yml', '.github/workflows/record-ios-physical-signoff.yml']) {
        mkdirSync(resolve(fixtureRoot, file.split('/').slice(0, -1).join('/')), { recursive: true });
        writeFileSync(resolve(fixtureRoot, file), read(file).replace(/\n/gu, newline), 'utf8');
      }
      return spawnSync(process.execPath, [resolve(root, 'scripts/validate-e2e-flows.mjs')], {
        cwd: fixtureRoot,
        encoding: 'utf8',
        env: { ...process.env, BOLO_APP_IDENTIFIER: 'com.bolo.hindi' },
      });
    } finally {
      rmSync(fixtureRoot, { recursive: true, force: true });
    }
  }
});

describe('nightly and release approval gates', () => {
  test('uses a schema-valid manual EAS trigger and a pinned Maestro version', () => {
    const nightly = read('.eas/workflows/nightly-maestro.yml');

    expect(nightly).toContain('workflow_dispatch: {}');
    expect(nightly).toContain('maestro_version: 2.8.0');
  });

  test('records physical-device approval only through a post-TestFlight manual dispatch', () => {
    const releaseWorkflow = read('.github/workflows/release-ios.yml');
    const signoffWorkflow = read('.github/workflows/record-ios-physical-signoff.yml');

    expect(releaseWorkflow).not.toContain('physical_iphone_signoff:');
    expect(releaseWorkflow).toContain('Record iOS physical signoff');
    expect(signoffWorkflow).toContain('workflow_dispatch:');
    expect(signoffWorkflow).toContain('checks_completed:');
    expect(signoffWorkflow).toContain('test "$CHECKS_COMPLETED" = "true"');
    expect(signoffWorkflow).toContain('$GITHUB_ACTOR');
  });

  test.each([
    [{ VOICE_CHECKS_COMPLETED: 'false' }, false],
    [{ VOICE_EVIDENCE: '' }, false],
    [{ VOICE_EVIDENCE: '   ' }, false],
    [{ SIGNOFF_NOTES: '  ' }, false],
    [{}, true],
  ])('requires real iPhone voice confirmation and observations: %j', (overrides, passes) => {
    const workflow = read('.github/workflows/record-ios-physical-signoff.yml');
    const gate = matchingBlock(workflow, '      - name: Require an explicit, attributable signoff', '      - name: Record physical-iPhone test evidence')
      .split('run: |\n')[1]?.replace(/^          /gmu, '');
    if (!gate) throw new Error('Missing physical signoff validation script.');
    const result = spawnSync('/bin/bash', ['-c', gate], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        RELEASE_COMMIT: 'a'.repeat(40),
        EAS_BUILD_ID: 'test-build',
        TESTFLIGHT_BUILD: '1.0 (1)',
        CHECKS_COMPLETED: 'true',
        VOICE_CHECKS_COMPLETED: 'true',
        VOICE_EVIDENCE: 'Recognized both utterances; heard replies finish; second turn ready; microphone released.',
        SIGNOFF_NOTES: 'Test iPhone and iOS version',
        ...overrides,
      },
    });
    expect(result.status === 0).toBe(passes);
  });
});

describe('release secret scoping', () => {
  const releaseWorkflow = read('.github/workflows/release-ios.yml');
  const privilegedJob = matchingBlock(releaseWorkflow, '  build_inspect_submit:');
  const jobHeader = matchingBlock(privilegedJob, '  build_inspect_submit:', '    steps:');

  test('does not expose release secrets through the job environment', () => {
    expect(jobHeader).not.toContain('secrets.');
  });

  test('exposes Expo authentication only to the three EAS commands that need it', () => {
    expect(privilegedJob.match(/EXPO_TOKEN:\s+\$\{\{ secrets\.EXPO_TOKEN \}\}/gu)).toHaveLength(3);
  });

  test('exposes release metadata only to validation, build, and submission', () => {
    const metadataSecrets = [
      'BOLO_PUBLISHER_NAME',
      'BOLO_SUPPORT_EMAIL',
      'BOLO_REVIEW_FIRST_NAME',
      'BOLO_REVIEW_LAST_NAME',
      'BOLO_REVIEW_EMAIL',
      'BOLO_REVIEW_PHONE',
    ];

    for (const secret of metadataSecrets) {
      const pattern = new RegExp(`${secret}:\\s+\\$\\{\\{ secrets\\.${secret} \\}\\}`, 'gu');
      expect(privilegedJob.match(pattern)).toHaveLength(3);
    }
  });

  test('requires HTTPS for the EAS artifact URL and every redirect', () => {
    const downloadStep = matchingBlock(
      privilegedJob,
      '      - id: eas_build',
      '      - id: inspect',
    );

    expect(downloadStep).toContain("--proto '=https'");
    expect(downloadStep).toContain("--proto-redir '=https'");
  });
});

describe('dependency advisory fallback gate', () => {
  const acceptedAdvisory = {
    schemaVersion: 2,
    reviewBy: '2099-03-31',
    allowedAdvisories: [
      {
        package: 'image-size',
        advisory: 'GHSA-w3rx-r6r6-pgpr',
        severity: 'high',
        usage: 'build-only',
        rationale: 'Reviewed Metro build-only path.',
        pathFingerprint: {
          isDirect: false,
          nodes: ['node_modules/image-size'],
          effects: ['metro'],
        },
      },
    ],
  };
  const acceptedReport = {
    metadata: { vulnerabilities: { high: 1, critical: 0 } },
    vulnerabilities: {
      'image-size': {
        severity: 'high',
        isDirect: false,
        nodes: ['node_modules/image-size'],
        effects: ['metro'],
        via: [
          {
            severity: 'high',
            url: 'https://github.com/advisories/GHSA-w3rx-r6r6-pgpr',
          },
        ],
      },
    },
  };

  function evaluate(
    productionReport: object,
    fullReport = productionReport,
    today = '2099-01-01',
    rootManifest: object = { dependencies: {} },
    runtimeSources: Array<{ path: string; content: string }> = [],
    baseline: object = acceptedAdvisory,
  ) {
    const invocation = [
      "import { evaluateAuditReports } from './scripts/audit-runtime-dependencies.mjs';",
      `const result = evaluateAuditReports(${JSON.stringify({
        baseline,
        fullReport,
        productionReport,
        rootManifest,
        runtimeSources,
        today,
      })});`,
      'process.stdout.write(JSON.stringify(result));',
    ].join('\n');
    const result = spawnSync(process.execPath, ['--input-type=module', '--eval', invocation], {
      cwd: root,
      encoding: 'utf8',
    });
    if (result.status !== 0) throw new Error(result.stderr);
    return JSON.parse(result.stdout) as { errors: string[] };
  }

  test('audits the complete dependency tree when Dependency Review is unavailable', () => {
    const auditScript = read('scripts/audit-runtime-dependencies.mjs');
    const ciWorkflow = read('.github/workflows/ci.yml');

    expect(auditScript).toContain("['audit', '--omit=dev', '--json']");
    expect(auditScript).toContain("['audit', '--json']");
    expect(ciWorkflow).toContain('Audit production and full dependency trees against the accepted baseline');
    expect(ciWorkflow).toContain('fail-on-severity: high');
    expect(auditScript).toContain("'.mjs', '.cjs'");
    expect(auditScript).toContain("'.mts', '.cts'");
  });

  test('accepts only the reviewed production path for a baselined advisory', () => {
    expect(evaluate(acceptedReport).errors).toEqual([]);
  });

  test('rejects a new production path carrying an already-baselined advisory', () => {
    const changedPathReport = JSON.parse(JSON.stringify(acceptedReport)) as typeof acceptedReport;
    changedPathReport.vulnerabilities['image-size'].effects.push('runtime-image-renderer');
    changedPathReport.vulnerabilities['image-size'].nodes.push('node_modules/runtime-image-renderer/node_modules/image-size');

    expect(evaluate(changedPathReport).errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/path fingerprint/u)]),
    );
  });

  test('rejects a direct dependency carrying an already-baselined advisory', () => {
    const directReport = JSON.parse(JSON.stringify(acceptedReport)) as typeof acceptedReport;
    directReport.vulnerabilities['image-size'].isDirect = true;

    expect(evaluate(directReport).errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/path fingerprint/u)]),
    );
  });

  test('rejects a new high advisory introduced only in the full dependency tree', () => {
    const changedFullReport = JSON.parse(JSON.stringify(acceptedReport)) as typeof acceptedReport & {
      vulnerabilities: Record<string, typeof acceptedReport.vulnerabilities['image-size']>;
    };
    changedFullReport.metadata.vulnerabilities.high = 2;
    changedFullReport.vulnerabilities['new-build-package'] = {
      severity: 'high',
      isDirect: false,
      nodes: ['node_modules/new-build-package'],
      effects: ['metro'],
      via: [
        {
          severity: 'high',
          url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc',
        },
      ],
    };

    expect(evaluate(acceptedReport, changedFullReport).errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/unapproved high advisory GHSA-AAAA-BBBB-CCCC/u)]),
    );
  });

  test('rejects an expired advisory baseline', () => {
    expect(evaluate(acceptedReport, acceptedReport, '2100-01-01').errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/baseline expired/u)]),
    );
  });

  test.each(['2098-01-01', '2100-01-01'])('does not expire an empty advisory baseline reviewed on %s', (reviewBy) => {
    const cleanReport = {
      metadata: { vulnerabilities: { high: 0, critical: 0 } },
      vulnerabilities: {},
    };
    const emptyBaseline = { ...acceptedAdvisory, reviewBy, allowedAdvisories: [] };

    expect(evaluate(cleanReport, cleanReport, '2099-01-01', { dependencies: {} }, [], emptyBaseline).errors).toEqual([]);
  });

  test('still rejects unapproved high advisories after an empty baseline review date', () => {
    const emptyBaseline = { ...acceptedAdvisory, allowedAdvisories: [] };
    const result = evaluate(acceptedReport, acceptedReport, '2100-01-01', { dependencies: {} }, [], emptyBaseline);

    expect(result.errors).toEqual([
      'production dependency tree: unapproved high advisory GHSA-W3RX-R6R6-PGPR affects image-size.',
      'full dependency tree: unapproved high advisory GHSA-W3RX-R6R6-PGPR affects image-size.',
    ]);
  });

  test('still validates calendar dates for an empty advisory baseline', () => {
    const emptyBaseline = { ...acceptedAdvisory, reviewBy: '2099-02-30', allowedAdvisories: [] };

    expect(evaluate(acceptedReport, acceptedReport, '2099-01-01', { dependencies: {} }, [], emptyBaseline).errors).toEqual([
      'The dependency audit baseline has an invalid schema.',
    ]);
  });

  test('rejects a baseline review date more than 90 days away', () => {
    const longLivedBaseline = {
      ...acceptedAdvisory,
      reviewBy: '2099-04-02',
    };

    expect(evaluate(
      acceptedReport,
      acceptedReport,
      '2099-01-01',
      { dependencies: {} },
      [],
      longLivedBaseline,
    ).errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/no more than 90 days/u)]),
    );
  });

  test('rejects a blocking dependency chain that does not resolve to a GHSA', () => {
    const changedFullReport = JSON.parse(JSON.stringify(acceptedReport)) as typeof acceptedReport & {
      vulnerabilities: Record<string, {
        severity?: string;
        isDirect: boolean;
        nodes: string[];
        effects: string[];
        via: Array<string | { severity: string; url: string }>;
      }>;
    };
    changedFullReport.metadata.vulnerabilities.high = 2;
    changedFullReport.vulnerabilities['mystery-package'] = {
      severity: 'high',
      isDirect: false,
      nodes: ['node_modules/mystery-package'],
      effects: [],
      via: ['missing-transitive-package'],
    };

    expect(evaluate(acceptedReport, changedFullReport).errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/does not resolve to a recognized GHSA/u)]),
    );
  });

  test('rejects an unclassified audit record instead of hiding it behind a known GHSA', () => {
    const changedFullReport = JSON.parse(JSON.stringify(acceptedReport)) as typeof acceptedReport & {
      vulnerabilities: Record<string, {
        severity?: string;
        isDirect: boolean;
        nodes: string[];
        effects: string[];
        via: Array<string | { severity: string; url: string }>;
      }>;
    };
    changedFullReport.metadata.vulnerabilities.high = 2;
    changedFullReport.vulnerabilities['unclassified-package'] = {
      isDirect: false,
      nodes: ['node_modules/unclassified-package'],
      effects: [],
      via: ['missing-transitive-package'],
    };

    expect(evaluate(acceptedReport, changedFullReport).errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/has no recognized vulnerability severity/u)]),
    );
  });

  test('rejects a stale baseline entry after an advisory disappears', () => {
    const cleanReport = {
      metadata: { vulnerabilities: { high: 0, critical: 0 } },
      vulnerabilities: {},
    };

    expect(evaluate(cleanReport, cleanReport).errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/no longer reported/u)]),
    );
  });

  test('rejects direct runtime declaration or source use of a build-only baseline package', () => {
    const rootManifest = { dependencies: { 'image-size': '^2.0.0' } };
    const runtimeSources = [{
      path: 'src/app/example.mjs',
      content: "import imageSize from 'image-size';",
    }];
    const errors = evaluate(
      acceptedReport,
      acceptedReport,
      '2099-01-01',
      rootManifest,
      runtimeSources,
    ).errors;

    expect(errors).toEqual(expect.arrayContaining([
      expect.stringMatching(/listed in root dependencies/u),
      expect.stringMatching(/src\/app\/example\.mjs imports build-only/u),
    ]));
  });

  test('accepts a reviewed runtime-transitive advisory but still rejects direct use of it', () => {
    const runtimeBaseline = JSON.parse(JSON.stringify(acceptedAdvisory)) as typeof acceptedAdvisory;
    runtimeBaseline.allowedAdvisories[0]!.usage = 'runtime-transitive';
    Object.assign(runtimeBaseline.allowedAdvisories[0]!, { intermediates: [] });

    expect(evaluate(acceptedReport, acceptedReport, '2099-01-01', { dependencies: {} }, [], runtimeBaseline).errors)
      .toEqual([]);
    expect(evaluate(
      acceptedReport,
      acceptedReport,
      '2099-01-01',
      { dependencies: { 'image-size': '^2.0.0' } },
      [],
      runtimeBaseline,
    ).errors).toEqual(expect.arrayContaining([expect.stringMatching(/listed in root dependencies/u)]));
  });

  describe('runtime-transitive intermediates', () => {
    const intermediateFingerprint = { isDirect: false, nodes: ['node_modules/css-select'], effects: ['react-native-svg'] };
    const chainBaseline = {
      schemaVersion: 2,
      reviewBy: '2099-03-31',
      allowedAdvisories: [{
        package: 'domutils',
        advisory: 'GHSA-42h4-gpjh-8xhf',
        severity: 'high',
        usage: 'runtime-transitive',
        rationale: 'Reviewed react-native-svg path.',
        pathFingerprint: { isDirect: false, nodes: ['node_modules/domutils'], effects: ['css-select'] },
        intermediates: [{ package: 'css-select', pathFingerprint: intermediateFingerprint }],
      }],
    };
    function chainReport(cssSelectEffects = ['react-native-svg']) {
      return {
        metadata: { vulnerabilities: { high: 2, critical: 0 } },
        vulnerabilities: {
          domutils: {
            severity: 'high',
            isDirect: false,
            nodes: ['node_modules/domutils'],
            effects: ['css-select'],
            via: [{ severity: 'high', url: 'https://github.com/advisories/GHSA-42h4-gpjh-8xhf' }],
          },
          'css-select': {
            severity: 'high',
            isDirect: false,
            nodes: ['node_modules/css-select'],
            effects: cssSelectEffects,
            via: ['domutils'],
          },
        },
      };
    }
    const run = (report: object, rootManifest: object = { dependencies: {} }, sources: { path: string; content: string }[] = [], baseline: object = chainBaseline) =>
      evaluate(report, report, '2099-01-01', rootManifest, sources, baseline).errors;

    test('accepts the exact reviewed chain', () => {
      expect(run(chainReport())).toEqual([]);
    });

    test('rejects a new consumer of the intermediate package', () => {
      expect(run(chainReport(['react-native-svg', 'some-new-package']))).toEqual(
        expect.arrayContaining([expect.stringMatching(/path fingerprint for intermediate css-select changed/u)]),
      );
    });

    test('rejects direct declaration or import of the intermediate package', () => {
      expect(run(
        chainReport(),
        { dependencies: { 'css-select': '^5.0.0' } },
        [{ path: 'src/lib/example.ts', content: "import { selectAll } from 'css-select';" }],
      )).toEqual(expect.arrayContaining([
        expect.stringMatching(/css-select is baselined as build-only but is listed in root dependencies/u),
        expect.stringMatching(/src\/lib\/example\.ts imports build-only baselined package css-select/u),
      ]));
    });

    test('rejects an unlisted intermediate on an accepted advisory path', () => {
      const unlisted = JSON.parse(JSON.stringify(chainBaseline)) as typeof chainBaseline;
      unlisted.allowedAdvisories[0]!.intermediates = [];
      expect(run(chainReport(), { dependencies: {} }, [], unlisted)).toEqual(
        expect.arrayContaining([expect.stringMatching(/css-select carries an accepted advisory on a path that was not reviewed/u)]),
      );
    });

    test('requires a runtime-transitive entry to list its intermediates', () => {
      const missing = JSON.parse(JSON.stringify(chainBaseline)) as { allowedAdvisories: Record<string, unknown>[] };
      delete missing.allowedAdvisories[0]!.intermediates;
      expect(run(chainReport(), { dependencies: {} }, [], missing)).toEqual(
        expect.arrayContaining([expect.stringMatching(/must list every intermediate package/u)]),
      );
    });
  });

  test('rejects a baseline entry with an unknown usage', () => {
    const unknownUsage = JSON.parse(JSON.stringify(acceptedAdvisory)) as typeof acceptedAdvisory;
    unknownUsage.allowedAdvisories[0]!.usage = 'runtime';

    expect(evaluate(acceptedReport, acceptedReport, '2099-01-01', { dependencies: {} }, [], unknownUsage).errors)
      .toEqual(expect.arrayContaining([expect.stringMatching(/build-only or runtime-transitive usage/u)]));
  });

  test('rejects an optional runtime declaration of a build-only baseline package', () => {
    const rootManifest = {
      dependencies: {},
      optionalDependencies: { 'image-size': '^2.0.0' },
    };

    expect(evaluate(
      acceptedReport,
      acceptedReport,
      '2099-01-01',
      rootManifest,
    ).errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/listed in root optionalDependencies/u)]),
    );
  });
});
