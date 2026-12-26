# Release notes and lifecycle

Each published version uses a version-specific description, not a generic release template.

- Update `versionName` in Gradle, `APP_VERSION` and the corresponding entry in the `NEWS` array in `index.html`.
- For every update, add `release-notes/vX.Y.Z.md` with English Markdown sections and concrete changes. The build rejects missing or Arabic release notes. The in-app NEWS array remains localized independently.
- GitHub Actions appends channel-specific installation guidance and links to the build/tests and source commit. It releases the isolated test package on feature branches, and the official APK only on `main` with the existing signing approval checks.
- Release maintenance updates known official descriptions while preserving meaningful English changelog links and translated historical notes. Historical releases without a detailed changelog are labeled as such rather than given invented features. It keeps the latest generated test release for each unreleased version and archives superseded test releases as drafts. Where a matching official APK exists, previews of that version are archived. Tags, APK assets and official releases are never deleted. Custom or immutable releases are preserved; errors are reported in the workflow logs.
- Preview signing is still the CI debug key; make a backup when switching test builds.
