# Releasing

Delight is released only as binaries on this repository's
[Releases](https://github.com/slopus/delight-lang/releases) page, never to npm
(`package.json` is `private`, so `npm publish` refuses).

1. Set the new `version` in `package.json` (`npm version --no-git-tag-version minor`)
   and push it to `main`. `delight --version` prints it.
2. Start the **Release** workflow from `main`, on the Actions page or with:

   ```sh
   gh workflow run release.yml --ref main -f notes="What changed"
   ```

The workflow never starts by itself. It:

1. refuses a version that already has a tag;
2. runs `npm run check` and builds all five binaries on one Linux machine;
3. runs each binary on its own system: Linux, macOS (both on ARM and x64) and Windows x64;
4. only if every one works, tags the commit `v<version>` and publishes the
   release with the binaries and `SHA256SUMS`.

The binaries are not signed with an Apple or Windows certificate.
