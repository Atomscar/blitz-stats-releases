# Blitz Stats — update feed (OTA)

This repository is the permanent update channel for **Blitz Stats** (Windows app).

- `latest.yml` — the update feed read by the app (electron-updater, generic provider).
  Stable URL, updated in place on every release:
  `https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main/latest.yml`
- The installer binary itself is linked from `latest.yml` (`files[].url`).

How a release is published: build the installer, upload it, regenerate
`latest.yml` with its sha512/size, and push the new `latest.yml` here.
The app checks this feed on launch and on "Проверить обновления".
