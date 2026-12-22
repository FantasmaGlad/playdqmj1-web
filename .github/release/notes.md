## Files

| File | Content |
| :--- | :--- |
| `playdqmj1-web-@VERSION@.tar.zst` | Both domains, their security headers, licenses, `version.json` and the checksum of every file |
| `*.cdx.json` | CycloneDX bill of materials |
| `*.sigstore.json` | Provenance attestation of the archive and of the bill of materials |
| `SHA256SUMS`, `SHA256SUMS.asc` | Checksums and their signature by the release key |

No game data is part of the release.

## Update

On a host set up by [playdqmj1-server](https://github.com/FantasmaGlad/playdqmj1-server):

```bash
playdqmj1-install web @VERSION@
```

`playdqmj1-install --rollback web` returns to the former version.

## Verification

The primary fingerprint of the release key is `7AF3AFFCF7102D5D244F1D6F73F4573A6E278260`.

```bash
base=https://github.com/@REPOSITORY@/releases/download/v@VERSION@
archive=playdqmj1-web-@VERSION@.tar.zst
curl -fsSLO "$base/$archive" -O "$base/$archive.sigstore.json" -O "$base/SHA256SUMS" -O "$base/SHA256SUMS.asc"
curl -fsSL https://raw.githubusercontent.com/@REPOSITORY@/main/.github/release/playdqmj1-release-key.asc | gpg --import
gpg --verify SHA256SUMS.asc SHA256SUMS
sha256sum --check --ignore-missing SHA256SUMS
gh attestation verify "$archive" --bundle "$archive.sigstore.json" --repo @REPOSITORY@ \
  --cert-identity "https://github.com/@REPOSITORY@/.github/workflows/release.yml@refs/tags/v@VERSION@"
```

`gpg --verify` must print `Good signature` and the fingerprint above.
