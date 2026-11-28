# Install, verify and remove VEILOX

The Chrome host and desktop app run in your user account. Keep the source checkout in a stable location so Chrome can find the host executable after setup.

## Windows and macOS source setup

1. Install Chrome, Node.js, pnpm and Rust. Follow the [desktop prerequisites](../README.md#desktop-app) for Windows build tools and WebView2. On macOS, install the Xcode command-line tools. [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)
2. From the repository root, run `pnpm install --frozen-lockfile` and `pnpm chatgpt:setup`. The installer registers the native host for your Windows user or installs the Chrome Native Messaging manifest under your macOS Library. [Chrome Native Messaging locations](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging#native-messaging-host-location)
3. Open `chrome://extensions`, turn on **Developer mode**, and load `apps/extension/stage-2` as an unpacked extension. If the pilot is already loaded, click its **Reload** icon, then refresh ChatGPT. Run the [synthetic Send and Enter checks](../README.md#test-send-and-enter).
4. Run `pnpm run dev` to open the desktop. Open **Management**, save the email action, and check one synthetic `demo@example.com` draft in Playground and one on each supported Chrome Send path. Use **Refresh** to read the latest Desktop and Chrome decisions.

The desktop package is separate from Chrome setup. Build it using `pnpm build --bundles msi -- --locked` on Windows or `pnpm build --bundles app -- --locked` on macOS. Look under `apps/desktop/src-tauri/target/release/bundle/`. The Windows MSI installs per machine and requires elevation. A local macOS build produces a `.app`. The GitHub Actions workflow is configured to archive that bundle before uploading it. Extract the macOS CI archive to recover the executable app bundle. Public signing and notarization require release credentials.

## Upgrade or roll back

Upgrade the scanner and extension together. Pull the intended revision, run `pnpm chatgpt:setup`, reload the extension, refresh ChatGPT, then repeat the synthetic checks. Version mismatches hold drafts on recognized Send paths.

Before switching, choose a revision that advertises both protocol 3 and database schema 1. Stage 3 commit `165e74c` is the first such Windows baseline. The earlier Stage 2 pilot uses protocol 2 and has no shared policy database. macOS has no earlier verified rollback baseline in this repository.

Close your ChatGPT tabs before rolling back. After checking the target's compatibility, unregister the current host with `pnpm chatgpt:remove` and remove the current unpacked extension in Chrome. Build and load the desktop, host and extension from the target checkout, then repeat the two Send checks. If setup fails or the target rejects the database, run `pnpm chatgpt:remove` from the target checkout if it registered a host. Remove its extension, run setup from the original checkout, load the original extension and repeat the checks. Keep the live database in place to preserve policy and purge history.

## Uninstall

1. In Desktop **Management**, use **Clear history** if you want to delete local decision history.
2. Remove **VEILOX for ChatGPT** under `chrome://extensions`, then run `pnpm chatgpt:remove` from the registered checkout.
3. Uninstall the packaged desktop app through Windows Settings or remove the macOS app bundle. For source use, close the app and keep or remove the checkout as needed. Host removal and desktop uninstall leave the local policy database in `%LOCALAPPDATA%/VEILOX/settings.sqlite3` on Windows or `~/Library/Application Support/VEILOX/settings.sqlite3` on macOS.

The [release record](stage-4.md) lists the verification performed for each platform.
