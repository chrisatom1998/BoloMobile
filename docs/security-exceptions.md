# Dependency security exceptions

Two temporary high-severity exceptions are active.

## Active exceptions

- [GHSA-42h4-gpjh-8xhf](https://github.com/advisories/GHSA-42h4-gpjh-8xhf) (`domutils`, excessive CPU in `removeSubsets()` on very large documents) and [GHSA-67qx-9g9r-35qr](https://github.com/advisories/GHSA-67qx-9g9r-35qr) (`domutils`, nested feed items multiply media objects in `getFeed()`). Both affect every `domutils` release up to 4.0.2. Bolo reaches `domutils` only through `react-native-svg` → `css-select@5`, which requires `domutils@^3`, and no patched 3.x release exists; `domutils` 4 is an ESM-only rewrite that `css-select@5` cannot load. The app never imports `domutils` or `css-select` itself, never calls `getFeed()`, and only parses SVG markup bundled with the app, never markup from users or the network. Accepted by chris johnson on 2026-12-28 until 2027-01-27. Remove these exceptions as soon as `react-native-svg` or `css-select` moves to a patched `domutils`.

## Historical remediation

On 2026-09-03, the Expo SDK 57 patch update replaced the dependency versions that had reported two high-severity `image-size` advisories. Because `npm audit` no longer reports those advisories, their temporary records were removed from this document, the runtime audit baseline, and the release gate.

On 2026-10-29, the lockfile was bumped so the remaining high-severity findings cleared without a new exception:

- `zod` is pinned to 4.6.7, which includes the fix for [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) (memory use while checking very large lists).
- `node-forge` is pinned to 1.6.0, which is past [GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv) and the December 2026 advisories that affect 1.4.x.
- [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) (`braces`) is no longer reported, so its exception was removed.

If either old advisory appears again, the audit gate will treat it as an unapproved high-severity finding and block release. Any future exception requires a new, explicit security review and a matching code change.

<!-- acceptance-record:begin -->
```json
{
  "version": 1,
  "exceptions": [
    { "ghsa": "GHSA-42h4-gpjh-8xhf", "module": "domutils", "owner": "chris johnson", "acceptedOn": "2026-12-28", "expires": "2027-01-27" },
    { "ghsa": "GHSA-67qx-9g9r-35qr", "module": "domutils", "owner": "chris johnson", "acceptedOn": "2026-12-28", "expires": "2027-01-27" }
  ]
}
```
<!-- acceptance-record:end -->
