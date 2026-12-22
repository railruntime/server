# Server distribution checklist

The [AGPL-3.0-only license](../LICENSE) covers original application code, including the embedded web client and its UI assets. The [brand policy](https://github.com/railruntime/branding/blob/main/BRAND_USAGE.md) addresses names and claims of endorsement. General guides use [CC BY-SA 4.0](../LICENSES/CC-BY-SA-4.0.txt).

- Keep the license and applicable notices with copies. The web build embeds [third-party notices](../web/public/THIRD_PARTY_NOTICES.txt) at `/THIRD_PARTY_NOTICES.txt`. They cover the current Go runtime and linked modules, React, React DOM, Scheduler, Lucide and Tailwind. Recheck the actual bundle and transitive dependencies on upgrades.
- For distributed binaries or images, arrange access to the corresponding source in accordance with the license. Include matching revisions, changes, dependency sources as required, lockfiles and build and installation scripts. Exclude operator data and secrets.
- Modified servers supporting remote interaction must prominently offer those users the corresponding source of the running version over the network at no charge under section 13. Verify the offer and download as a user. A link to a different upstream version is insufficient.
- Before release, review any additional assets, generated code, development tools or container components distributed alongside the application. The notice inventory is scoped to the application build.
