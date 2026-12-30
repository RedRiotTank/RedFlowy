# Upstream provenance

RedFlowy was assembled on 2026-12-22 by Alberto Plaza (RedRiotTank) from the
following pinned upstream revisions. Every source file imported from upstream
keeps its original contents unless listed under "Changes made by RedFlowy".

| Component | Upstream repository | Pinned revision | License | Location in RedFlowy |
|---|---|---|---|---|
| AppFlowy (Flutter app + Rust backend) | <https://github.com/AppFlowy-IO/AppFlowy> | `8fcee27d9bd93aad4ee0191d5d8d915d6a9a4e93` (main, 2026-10-28) | AGPL-3.0 | `frontend/`, `README.md` (replaced), root files |
| AppFlowy Editor | <https://github.com/AppFlowy-IO/appflowy-editor> | `470c4e77c71b63f693ce0923a927afcd667d6f3b` | AGPL-3.0 / MPL-2.0 (dual) | `third_party/appflowy-editor/` |
| AppFlowy Board | <https://github.com/AppFlowy-IO/appflowy-board> | `e8317c0d1af8d23dc5707b02ea43864536b6de91` | AGPL-3.0 / MPL-2.0 (dual) | `third_party/appflowy-board/` |
| AppFlowy Editor Plugins | <https://github.com/AppFlowy-IO/AppFlowy-plugins> | `4efcff720ed01dd4d0f5f88a9f1ff6f79f423caa` | AGPL-3.0 / MPL-2.0 (dual) | `third_party/appflowy-plugins/` |
| AppFlowy Collab | <https://github.com/AppFlowy-IO/AppFlowy-Collab> | `4dfccefb9e4fd35240107b93fb4b5966295b452e` | AGPL-3.0 | `third_party/appflowy-collab/` |
| AppFlowy Cloud (client libraries subset) | <https://github.com/AppFlowy-IO/AppFlowy-Cloud> | `592f644a24beb159d45f25a4cabc34621ef7382c` | AGPL-3.0 | `third_party/appflowy-cloud/` |
| AppFlowy Web | <https://github.com/AppFlowy-IO/AppFlowy-Web> | `14a7f5a2de03efc5ce36304d0d560c0da6b7bdf1` (2025-08-08, compatible with legacy AGPL server) | AGPL-3.0 | `apps/web/` |
| AppFlowy Cloud (legacy open-source server) | <https://github.com/AppFlowy-IO/AppFlowy-Cloud> | `c5bcfd33edd46ced4a9b4fdb7ddb3bbf8c0326da` | AGPL-3.0 | `services/server/` |

The AppFlowy Cloud revision is the legacy open-source repository that AppFlowy
itself states is governed by its original AGPL-3.0 license. Only the following
client-side libraries were copied (the dependency closure of `client-api`,
`client-api-entity` and `workspace-template` used by the desktop Rust backend):

- `libs/client-api`
- `libs/client-api-entity`
- `libs/workspace-template`
- `libs/app-error`
- `libs/appflowy-ai-client`
- `libs/client-websocket`
- `libs/collab-rt-entity`
- `libs/collab-rt-protocol`
- `libs/database-entity`
- `libs/gotrue`
- `libs/gotrue-entity`
- `libs/infra`
- `libs/shared-entity`

Excluded from AppFlowy Cloud: all server services (`services/`), `admin_frontend`,
`migrations/`, `src/` server binary, Docker/NGINX/deployment files, `xtask`,
`email_template`, and any code from the closed-source commercial repositories
(`AppFlowy-SelfHost-Commercial` and the proprietary cloud server). A trimmed
`third_party/appflowy-cloud/Cargo.toml` workspace manifest was written to
declare only these vendored libraries and the workspace dependency versions they
use, copied from the same upstream revision.

For the self-hostable server (`services/server/`) the full legacy AGPL-3.0
AppFlowy-Cloud source at `c5bcfd33edd46ced4a9b4fdb7ddb3bbf8c0326da` is vendored.
Upstream's own README states that this legacy repository's code is governed by
its original AGPL-3.0 license and that newer self-hosted/server code is a
separate closed-source commercial codebase. Only the AGPL project source was
copied; `SELF_HOST_LICENSE_AGREEMENT.md` (a commercial agreement file) and any
closed-source/commercial code were excluded. GoTrue is built at image build
time from the open-source MIT-licensed <https://github.com/AppFlowy-IO/auth>
branch `0.8.0` using `services/server/docker/gotrue/Dockerfile`.

Third-party dependencies are not vendored; they are fetched at build time from
pub.dev, crates.io and their own public git repositories under the versions
pinned by `frontend/appflowy_flutter/pubspec.lock` and
`frontend/rust-lib/Cargo.lock`. This includes user forks referenced by upstream
such as `LucasXu0/*`, `Xazin/flutter_calendar_view`,
`jamesblasco/modal_bottom_sheet`, `leanflutter/window_manager`,
`appflowy/langchain-rust` (MIT), and `rust-rocksdb/rust-rocksdb`.

## Changes made by RedFlowy

Date: 2026-12-22. Author: Alberto Plaza (RedRiotTank).

1. **Single-repository consolidation (no GitHub forks of upstream repos).**
   Imported the pinned snapshots above into this one repository. Removed
   upstream `.git` metadata; upstream history remains available at the URLs and
   commit hashes above.

2. **Local dependency paths instead of upstream Git URLs.**
   - `frontend/appflowy_flutter/pubspec.yaml`:
     `appflowy_board`, `appflowy_editor` and `appflowy_editor_plugins` now use
     `path:` entries pointing to `third_party/`.
   - `frontend/rust-lib/Cargo.toml`:
     `client-api`, `client-api-entity` and `workspace-template` point to
     `third_party/appflowy-cloud/libs/...`; the `collab*` crates in
     `[patch.crates-io]` point to `third_party/appflowy-collab/...`.
   - Lockfiles were regenerated to match the local paths.

3. **Rebranding (brand and logos).**
   - Replaced AppFlowy logo/icon/splash assets with original RedFlowy artwork:
     flowy icon set (`app_logo*.svg`), `assets/images/flowy_logo*.svg`,
     `redflowy_launch_splash.jpg` (renamed from `appflowy_launch_splash.jpg`),
     Linux packaging logo, web favicons/icons, Android launchers, iOS/macOS app
     icons and launch images, and the Windows `.ico`.
   - Changed visible product metadata: `PRODUCT_NAME=RedFlowy` in
     `frontend/Makefile.toml`; Linux `BINARY_NAME=RedFlowy`,
     `APPLICATION_ID=io.redflowy.redflowy`, GTK window title, DEB/RPM metadata
     and maintainer/URL; `description` in the Flutter `pubspec.yaml`; and the
     `appName` translation string in every locale file.
   - Renamed the splash image reference
     `frontend/appflowy_flutter/lib/user/presentation/screens/splash_screen.dart`.
   - Internal identifiers (`name: appflowy` Dart package, Rust crate/package
     names, `io.appflowy.*` platform identifiers outside Linux, `appflowy-flutter`
     URI scheme, upstream service URLs, some UI strings and docs) are retained
     for the initial compile milestone and are pending a follow-up rename. They
     are identifiers only and do not assert official affiliation.

4. **Attribution and license compliance.**
   - Kept the upstream AGPL-3.0 `LICENSE` unchanged.
   - Kept every vendored component's original `LICENSE` and `README`.
   - Added `NOTICE.md` and this `UPSTREAM.md` documenting origin, copyright,
     licenses, exact commits and modifications.
   - Replaced the root `README.md` with RedFlowy information and explicit
     non-affiliation/trademark statements; the original upstream README is
     preserved verbatim for attribution at `doc/UPSTREAM_README.md`.

5. **Self-contained local demo and CI (2026-12-22).**
   - `frontend/appflowy_flutter/dev.env` sets `AUTHENTICATOR_TYPE=0` so the
     default build runs in local/offline mode instead of pointing at the
     upstream AppFlowy Cloud beta.
   - Added `.github/workflows/demo.yml` (KasmVNC desktop-stream demo) to rebuild
     the Linux bundle and redeploy the public demo on every push to `main`;
     later superseded by `.github/workflows/web-demo.yml` and removed.
   - The inherited upstream workflows are disabled in GitHub repository
     settings (their files are left unchanged for provenance).

6. **Build reproducibility fix (2026-12-22).** Force-added upstream-tracked
   files that upstream's own `.gitignore` patterns would otherwise hide on a
   fresh import (`frontend/rust-lib/.cargo/config.toml`,
   `frontend/rust-lib/flowy-sqlite/.env`, the tracked `mr-IN.json` translation
   asset) and the generated Rust protobuf/event sources under
   `frontend/rust-lib/*/src/protobuf`, `frontend/rust-lib/*/resources/proto`,
   `third_party/appflowy-collab/collab-entity/src/proto/collab.rs` and
   `third_party/appflowy-cloud/libs/collab-rt-entity/src/realtime_proto.rs`, so
   clean checkouts and cached CI builds compile deterministically.

7. **Web client, self-host server and web demo (2026-12-22).**
   - Imported `AppFlowy-Web` commit `14a7f5a2de03efc5ce36304d0d560c0da6b7bdf1`
     (AGPL-3.0) into `apps/web/`. Current (Dec 2026) AppFlowy-Web targets the
     closed-source commercial server APIs (`/api/server-info`, `/view/...`) and
     is not compatible with the legacy AGPL server; the Aug 2025 web commit is
     contemporary with the legacy server and works end-to-end (login, workspace,
     WebSocket v2 sync). Replaced browser title/meta, logos, favicon, OG image
     and login welcome text with RedFlowy assets; full UI string/template
     cleanup is pending. Added `apps/web/Dockerfile.redflowy` building the web
     client with the deployment's public URLs (AF_BASE_URL/AF_GOTRUE_URL/
     AF_WS_URL/AF_WS_V2_URL).
   - Imported the legacy open-source `AppFlowy-Cloud` server source into
     `services/server/` (AGPL-3.0), added `/api/server-info` and
     `/api/server-info/auth-providers` compatibility endpoints in
     `src/api/server_info.rs`, and added RedFlowy Dockerfiles (`Dockerfile.redflowy`,
     `Dockerfile.runtime`) and a persistent-cache build script
     (`services/server/Dockerfile.redflowy`) and an idempotent SQL migration
     runner (`services/server/scripts/migrate.sh`). Excluded
     `SELF_HOST_LICENSE_AGREEMENT.md` and no commercial/closed-source code is
     used.
   - Added `deploy/compose/` (server + web + GoTrue + Postgres + Redis + MinIO +
     internal nginx), `deploy/build-images.sh` and self-hosting notes.
   - Added `.github/workflows/web-demo.yml` to rebuild and redeploy the web
     server + web client demo on every push to `main`; the old KasmVNC
     desktop-stream demo (`demo.yml`) is disabled and removed from the server.

8. **Collaboration MVP: accounts, invite links, guest links and page sharing (2026-12-22).**
   - Web client (`apps/web/`): added account creation (`SignUp`) and password-first
     login; added a workspace collaboration dialog (members, invite by email,
     invite links, view-only/edit guest links, revoke links); replaced the
     placeholder page share panel with private-page toggles, account sharing,
     per-page view/edit guest links and access revocation; added the public
     `/share/:token` guest landing page that can create a lightweight guest
     session without sending the visitor through signup; added read-only mode
     for view-only guest links.
   - Server (`services/server/`): added migration
     `20250725000000_collaboration.sql` (`af_share_link`,
     `af_share_link_acceptance`, `af_workspace_guest`, `af_view_privacy`,
     `af_view_share_grant`); implemented the previously stubbed sharing
     endpoints (`src/api/guest.rs`) and new share-link/privacy endpoints
     (`src/api/share.rs`); added server-side access-control wrappers in
     `src/biz/collab/collaboration.rs` that enforce per-view privacy/grants,
     guest read-only/edit levels, and restricted page-link guests in HTTP
     collab storage and realtime WebSocket sync; filtered the workspace folder
     tree for private pages and restricted guests; enforced view-level write
     permissions on page metadata operations and guarded missing page/folder
     mutation handlers; included guest workspaces in `/api/user/workspace` and
     `/api/workspace` for the web client; blocked unauthorized `batch_get_collab`
     reads; extended workspace member removal/leave cleanup for guest records
     and share-link acceptances; added pending-invitation listing for the UI.
   - All new functionality is implemented in RedFlowy code on top of the
     open-source AGPL/MPL/MIT components listed above; no proprietary or
     commercial AppFlowy code was used.

9. **Document width and resizable column layouts (2026-12-22).**
   - Added a per-page **Page width** setting in the document actions menu
     (`PageWidthSettings` + `src/utils/document-width.ts`) persisted in the
     existing view `extra.document_width` field: default (952px), **Full width**
     or **Custom** width (360–2400px, slider + exact px input). The editor,
     title and remote-selection overlay adapt to the selected width, and the
     setting is stored server-side with the page so every collaborator sees it.
   - Implemented Notion-style column layouts in the web editor: slash-menu
     items to insert 2, 3 or 4 columns; **Move left** / **Move right** actions
     in the block menu to turn a block and its neighbour into side-by-side
     columns, move blocks between existing columns, create a new column to the
     right, or move a block out of the columns; and draggable column resize
     handles between columns that persist the column `ratio` values in the
     collaborative Yjs document (shared and synced in real time).

10. **RedFlowy branding, profile pictures and collaboration polish (2026-12-22).**
   - Rewrote the workspace template Getting Started document and guide
     subpages (`services/server/libs/workspace-template/assets/`) in English for
     RedFlowy: removed AppFlowy social/download links (Twitter, Reddit, legacy
     GitHub/community URLs), linked the RedFlowy GitHub repository and the
     upstream AppFlowy repository, and documented RedFlowy's fork relationship,
     goals, self-hosting, collaboration, columns and page-width features.
   - Removed the "Upgrade to Pro Plan" and "Get AI Max" options from the
     workspace menu (`Workspaces.tsx`) and removed the Pro upsell button and
     subscription gating from publishing settings/homepage management;
     simplified the access-request approval page to remove the paid-plan
     upgrade modal and legacy support address.
   - Kept the RedFlowy favicon present after login: `ViewHelmet` no longer
     removes the favicon link, always falls back to the RedFlowy icon, and page
     titles use `| RedFlowy`; `index.html` declares the favicon as `image/x-icon`.
   - Pointed the top-right RedFlowy logo buttons (app, published page and mobile
     headers) to <https://github.com/RedRiotTank/RedFlowy> instead of the
     AppFlowy download flow, and replaced remaining AppFlowy links in the help
     menu and 404 page.
   - Added profile picture support: users can click their own avatar in the
     top-right presence bar and choose **Change profile picture** /
     **Remove profile picture**; the web client uploads via the existing
     `/api/user/asset/image` endpoint, stores the URL in the user's
     `metadata.icon_url`, and refreshes the local user cache. The legacy user
     image asset route was made readable without an auth header so avatars can
     render in `<img>` elements. Presence avatars and remote cursors now show
     the user's circular profile picture with initials as fallback instead of a
     text name label.
   - Fixed guest collaborators not seeing the owner's cursor: the legacy
     WebSocket v2 workspace actor now caches the latest awareness update per
     object/sender and replays it to newly joined sessions, so late-joining
     guests immediately see existing remote cursors; cached entries are removed
     when their session leaves.

11. **Collaboration bug fixes: title cursor, presence order, shared databases and access revocation (2026-12-22).**
   - Fixed the page title caret jumping to the beginning while typing: `TitleEditable` now keeps a stable debounced update callback and only rewrites the contenteditable DOM when the incoming title actually changed, preserving the caret position when an external update arrives while focused; pending edits flush on blur/cancel cleanly on Enter/Escape.
   - Stabilised the top-right presence stack: awareness users are deduplicated by uid and sorted deterministically (self first, then workspace owner/uid) instead of by changing awareness timestamps; overflow is shown as a compact `+N` badge with the full list in its popover.
   - Fixed guests invited to database pages such as To-dos: restricted page/guest grants are now resolved to the workspace database storage collab, database object ids and database row collabs in `RedFlowyCollabAccessControl` so database pages load over HTTP and WebSocket sync with the correct page grant level; the web client also uses the current workspace's `databaseStorageId` (not the selected personal workspace) when resolving database relations for shared workspaces.
   - Fixed removing workspace members from the Share & collaborate dialog (`removeWorkspaceMembers` now sends a plain email array, and the server DTO also accepts the legacy nested form) and made access revocation immediate: the WebSocket v2 workspace actor clears cached permissions for the removed user, pushes `AccessChanges` plus a permission-changed notification so the open client leaves the workspace/page, and member removal, per-view share revocation and share-link revocation all trigger this invalidation. Members and shared users are removed optimistically from the dialog lists.

12. **Guest access cleanup, template cleanup and release/self-hosting workflow (2026-12-22).**
   - Guest-link sessions (`*@guest.redflowy.local` accounts created by `startGuestSession`) no longer receive a personal workspace on signup, and `/api/user/workspace` hides any owner workspace from older guest accounts; when a guest's last shared workspace/page is revoked the web client ends the guest session (clears the token and redirects to `/login`) instead of dropping the visitor into an unrelated personal workspace.
   - Removed the bottom-left **Templates** shortcut from the web sidebar.
   - Removed all public references to the maintainer's demo deployment URL from the repository and from the default Getting Started template; self-hosting docs now use a generic `redflowy.example.com` placeholder.
   - Added runtime web configuration: `apps/web` loads `/runtime-config.js` (generated at container startup from `APPFLOWY_*` environment variables) with build-time Vite env fallbacks, so the same published web image works on any self-hosted domain without rebuilding. Added the `RedFlowy Release Images` GitHub Actions workflow to build and publish `gotrue`, `server` and `web` images to GHCR (`ghcr.io/redriottank/redflowy-*`) from `main` and version tags.
   - Split deployment workflows by branch: `main` publishes stable GHCR images, `stage` runs the demo/staging deploy workflow, and `develop` is the development branch. Updated Docker Compose defaults to pull the published GHCR images and renamed default self-host volume names away from `*_demo_*` (with local-image override support retained for source builds).

13. **Notion import worker and import fixes (2026-12-23).**
   - Built and shipped the existing `appflowy_worker` binary inside the RedFlowy server image (`deploy/build-server.sh`, `services/server/Dockerfile.runtime`) and added a `worker` service to `deploy/compose/docker-compose.yml` (reusing the server image with `command: ["appflowy_worker"]`) so Notion import tasks in the Redis `import_task_stream` are actually processed in self-hosted/demo deployments and GHCR images.
   - Fixed `src/api/data_import.rs` to derive the public host from `APPFLOWY_BASE_URL` / `APPFLOWY_WEB_URL` (or request host headers) instead of defaulting to `https://beta.appflowy.cloud`, and to store the real uploaded file size in `af_import_task` instead of `0`.
   - Bound the worker metrics listener to `0.0.0.0:4001` for container compatibility and prevented the worker background indexer from running when imports are enabled without AI configuration.
   - Verified end-to-end on the demo: an uploaded Notion Markdown+CSV export completed through the worker, creating the imported workspace and populated folders/databases.
   - Vendored the `collab-importer` crate at the same upstream revision as `services/server/libs/collab-importer` and patched `src/notion/walk_dir.rs` / `page.rs` for real Notion exports: subpage folders without the 32-char Notion id are now matched to their sibling `Name <id>.md` / `Name <id>_all.csv` files instead of creating duplicate pages/spaces; CSV row names are matched after trimming whitespace; UTF-8 BOM is stripped before parsing database CSV headers; the import container space is named `General` and the imported workspace/root view are renamed to the exported root page title.
   - Made Compose image pulling configurable (`REDFLOWY_PULL_POLICY`, default `missing`) so self-hosted users pull GHCR images by default while the stage demo can set `never` and deploy locally built images without Docker attempting a remote pull.

14. **Reliable large collaboration snapshots and linked board views (2026-12-23).**
   - Fixed a data-loss race in `appflowy-collaborate` collab persistence: collabs larger than `APPFLOWY_COLLAB_S3_THRESHOLD` store an empty placeholder row in Postgres and their data in S3, but both `bulk_insert_collab` (workspace snapshotting) and `upsert_collab_with_transaction` committed the empty Postgres row before the S3 upload finished. If the workspace actor stopped and cancelled the in-flight snapshot while the S3 upload was pending, the collab was left permanently unreadable. S3-backed snapshots are now uploaded (with retries returning an error on failure) before the Postgres transaction is committed, so cancellation leaves the previous snapshot intact.
   - Fixed linked board view creation failing on databases containing URL fields: `resolve_board_dependencies` now selects a single-select or checkbox field (falling back to a generated Status field) instead of `FieldType::can_be_group()`, which also matched URL fields that board grouping does not support.

15. **Mention polish, configurable buttons, database layouts and scoped table scrolling (2026-12-24).**
   - Removed the page-reference arrow overlay above document mention icons, enlarged mention icons, and added a subtle row-style hover highlight to inline page mentions. Sub-pages and mention links now show only the page icon and title.
   - Added a collaborative **Button** block (slash menu → Button) stored in document block data (label, icon, actions). Buttons support configurable actions: create a page in a selected database, open an existing page, and open a URL; created pages can open in the current view or stay closed. A gear popover with label/icon editing, action list, add/remove actions and Done button mirrors the Notion button experience. Button blocks use the standard collab document data model, so they sync and can be imported.
   - Added **List** and **Gallery** database view layouts alongside the existing Table/Grid, Board, and Calendar layouts. Both are available from the database add-view menu and the Layout view-settings menu; Calendar view creation from the UI now also seeds calendar field settings. Shared list rows and gallery cards support hover highlighting, row opening, and adding rows.
   - Fixed the database horizontal scrolling UI: inline database blocks are now constrained to their column/block width instead of using a full-page negative-offset overlay, so tables no longer overlap the left column or drift under other sections. Grid and Board views now render a slim native horizontal scrollbar inside the database bounds (instead of the full-screen sticky overlay) while keeping horizontal wheel/trackpad scrolling working.
   - Extended Notion import compatibility in `services/server/libs/collab-importer`: raw HTML `<button>` elements in Markdown exports are converted into RedFlowy button blocks (label, icon, `data-database`/`data-page`/`data-actions`/`data-open-mode` attributes), and CSV view filename hints (e.g. `Board …`, `Calendar …`, `List …`, `Gallery …`, `Table …`) set the imported database view layout. Notion's Markdown/CSV export format does not serialize interactive buttons or view layout metadata itself, so existing exports without those hints still import as Table views and buttons can be added/reconfigured in the editor.

16. **Deletable primary database views and responsive month calendar (2026-12-25).**
   - Database view tabs can now all be deleted as long as at least one visible view remains. Deleting the database page's primary folder/inline view no longer deletes the page or clears the whole database: the view is hidden from the tab list in the collaborative database document and the UI switches to the first remaining visible view. This removes the previous forced Table tab and lets a database display only List, Calendar, Gallery, etc. If all other views are removed, the last remaining view cannot be deleted.
   - Removed the fixed `1200px` minimum width from the month calendar header/rows and the `97px` minimum width from date cells, so the seven-day month grid fits the available column/page width without requiring horizontal scrolling. The calendar now grows/shrinks to the container width and only scrolls when the container itself is narrower than the usable grid.

17. **Calendar month/week/day views, compact gallery and Notion habit-tracker import support (2026-12-25).**
   - Made the calendar view switcher functional: the toolbar's disabled Month button is now a dropdown with Month, Week and Day views. The selected layout is stored in each view's collaborative `layout_settings.2.layout_ty` document field so it persists and syncs per database view; the legacy default stays Month.
   - Calendar views now render date-only database rows as all-day events (with full event cards containing the row's title, date, checkboxes and select properties, matching Notion habit-tracker style), use a readable 30-minute time grid for timed week/day views instead of 1-minute rows, keep week/day inside the viewport height, and stay width-responsive. Clicking property checkboxes in calendar event cards updates the row; row documents now sync edits lazily over the collaboration socket.
   - Added fallbacks so imported calendar views work even when Notion/AppFlowy did not seed calendar settings: if the configured date field is missing or not a Date property, the first Date field in the database is used automatically. Primary title cells also resolve single/multi-select option names to their display labels, so Notion exports where a repeated title column was detected as Select still show "Daily Habits" instead of a raw option id.
   - Fixed large imported/Notion databases showing empty views and empty calendars: page-view snapshots are now fetched/refreshed for database pages and row snapshots are keyed by the database id (not the page-view id), matching the row-doc lookup used by the database UI. Row documents are kept in memory from the page-view snapshot instead of opening a separate IndexedDB-backed Y.Doc for every row (which made ~950-row habit trackers take tens of seconds to load), and row websocket collab registration is deferred until a row is first edited to avoid requesting every row collab on page open. Checkbox edits still push their full state to the server and persist.
   - Redesigned the Gallery database view to be compact like Notion's list/gallery cards: two-column responsive rows with a small 32px icon/cover thumbnail, title, subtle row border and hover, and a "+ New page" card, replacing the oversized cover cards.
   - Verified on the demo `Habit Tracker` database with only its Calendar view visible: May/June 2024 dated rows render as habit cards in Month and Week views, the Month/Week/Day dropdown persists, checkboxes toggle and persist, and the calendar week fits the available width without horizontal scroll. `Areas` Gallery renders compact two-column cards.


18. **Editable Note row documents and configuration-aware Gallery cards (2026-12-25).**
   - Fixed database row documents (Notion note pages) showing only the title/properties with an endless editor skeleton: the row-document existence check was called with the derived document id while the server resolves the deterministic document collab from the row id, so it always reported missing and recreated orphaned views; the web client now sends the row id. Creating an orphaned document also now clears the loading state in `finally`, so newly created row documents immediately show the editable body instead of staying on the skeleton forever. The Notion importer now creates a default empty document collab when a row's Markdown contains only its heading (e.g. an empty note), and trims row names when matching them to CSV rows.
   - Made the Gallery database view configuration-aware through a dedicated virtual **text** property in the view's Properties settings. The Properties submenu for Gallery views now shows a non-draggable `text` toggle in addition to every document field (default off). Turning `text` on switches the gallery to large Notion-style note cards that preview the actual row document body text (loaded from the row's document collab, with a grey `Empty` placeholder when blank) and place the row icon/cover thumbnail and title in the footer. Turning `text` off returns to the compact two-column list-style cards; enabling other properties (checkbox, date, select, etc.) shows their values in a row underneath the compact card and increases its height slightly without ever switching to the note layout. The toggle state is stored per view in `field_settings` under a reserved key, and the gallery reacts live to settings changes.


19. **Calendar week board, optional time grid and configurable Add page panel (2026-12-25).**
   - Replaced the default hourly time-grid week/day views with a Notion-style 7-column week board (and single-column day board) that groups event cards by day, highlights today, and fits the available width. The hourly time-grid layout is still available behind a new per-view **Calendar → Show time grid** setting (off by default) and keeps exact slot selection for timed events.
   - Added configurable calendar **Add page** creation: clicking a day column/card, the hover `+` on a day header, an empty month day cell, or an empty time-grid slot opens a floating Add page panel pre-filled with the clicked date (and time for hourly slots). The panel always shows the primary title field and any properties enabled under **Calendar → Add page fields**; **Calendar → Default title** pre-fills the title (matching an existing Select option by name when the primary field is a Select). Checkbox properties render as a preconfigured checklist (e.g. Habit Tracker habits), Select fields render option dropdowns, and Number/Text/Date fields render matching inputs. Submitting creates a real database row with the date and configured property values, so the new card appears immediately in the calendar and remains editable.
   - Calendar layout settings are persisted in the collaborative calendar `layout_settings.2` (`show_time_grid`, `add_page_field_ids`, `default_title`), with safe defaults for existing/imported calendar views. Notion-imported date fields, checkbox habits and Select titles already map to these controls; because Notion's Markdown/CSV export does not serialize calendar view settings or templates, the Add page field list/default title can be configured once per imported view in the Calendar settings menu.


20. **Database settings schema editing, multiple calendar templates and compact month overflow (2026-12-27).**
   - Database **Settings → Properties** can now create and delete fields directly. **New property** opens a dialog for a name and field type (Text, Number, Checkbox, Select, Multi-select, Date, URL); the new field is added to the shared database schema, shown in the active view, and hidden by default in the other views until each view enables it. Non-primary real properties show a delete control that opens the existing destructive confirmation; deletion removes the field from every view's field order, filters, sorts, field settings, board groups, calendar quick-add configuration and row cells. Changing a view's layout now preserves its existing per-view field visibility and calendar/board settings instead of regenerating them, and each view owns its own `field_settings` visibility map.
   - Added multiple configurable **page templates** per calendar view. **Calendar → Page templates** opens a manager where users can add/remove templates, name them, set each template's default title, and configure default values for the view's configured Add page fields (checkbox/select/text/date controls). The Add page panel shows a template selector when more than one template exists and selecting a template fills the title and property defaults before the user creates the row; templates are stored per view in `layout_settings.2.add_page_templates` with `default_title` kept in sync for older clients.
   - Reworked the month calendar so event cards are compact single-line chips (icon/dot + resolved title) and each month row has a fixed height rather than expanding when a day contains many pages. When a day overflows, an `... N` control appears; clicking it opens a day panel listing every page for that date as full editable cards, and clicking a compact month chip opens the page directly.

21. **Independent calendar page templates with empty-page choice (2026-12-27).**
   - Reworked calendar page templates so each template owns its own characteristics instead of sharing one default-values form: template icon, template name, default title, its own selected set of properties, per-template default values for those properties, and optional initial page content text. The template manager lets users add/remove properties independently per template and edit its content.
   - The Add page panel now always lets users choose between **Empty page** and the configured templates when templates exist. Empty page uses the view's base `Empty page fields` with blank values; selecting a template loads that template's own properties, title, defaults, icon and content. Creating from a template sets the row icon, property cells, date and (when content is provided) seeds the row document paragraph text.

22. **Document-based calendar templates, daily template previews and calendar-specific preview settings (2026-12-27).**
   - Replaced the inline field/value template model with real document-page templates linked from calendar settings. **Calendar → Page templates** can create a new independent document page or link any existing workspace document; each linked template has **Show every day by default** and **Show completion ring** options, can be opened/edited as a normal page, and can be removed without deleting the page.
   - Calendar entries created from a template copy the template page's document content (headings, paragraphs and interactive `todo_list` checkboxes) into the new row's document collab. A template marked as default renders a virtual preview card on every visible day of the week/day/month calendar; checking a checkbox on a virtual preview creates that day's real database row from the template with that checkbox toggled. Existing template rows stay editable directly from the calendar card, updating their document checkboxes and completion percentage live. Clicking a month/day card without a template choice supports the explicit **Empty page** option, which creates a blank page with only the clicked date.
   - Added a per-view **Calendar preview properties** checklist in database settings so each property can be shown or hidden in calendar entry previews without changing database schema/visibility settings. Added both a per-template **Show completion ring** option and a calendar-level **Show completion ring** switch; the ring shows the percentage of checked template checkboxes.

23. **Per-template calendar preview properties and template checkbox editing (2026-12-27).**
   - Moved calendar preview property selection from one shared database-wide list to each linked document template (`documentTemplates[].previewFieldIds`). **Settings → Calendar** now groups the preview property toggles by template name, and the **Page templates** dialog has the same per-template checklist inside each template card. Existing views without per-template values safely migrate the previous shared preview field selection to their linked templates. Empty pages have no template, so no template preview properties are applied to them.
   - Added an inline **Checkbox items** editor to every template card in **Page templates**. Users can add, rename, toggle, or remove checkboxes without leaving the dialog; these are stored as real `todo_list` blocks in the template page document, so page creation copies them and the calendar completion ring reflects their checked percentage. Full page editing remains available through **Open page**.
   - Calendar-created entries and template previews now open as clean document pages: in Calendar view the database property list is hidden from row pages, so an **Empty page** has only its title and blank document body instead of showing unrelated database fields such as imported habit columns. The same database properties remain available in Table/Board/List/Gallery views.

24. **Separate calendar template documents from database columns (2026-12-27).**
   - Removed all database-property configuration from template cards in **Page templates** and removed the inline checkbox-item mini editor. A template card now contains only its **Name**, **Open page** (which opens the normal document editor for text, headings, lists, and checkboxes), **Show every day by default**, and **Show completion ring** controls; deleting a template link never deletes the underlying document page.
   - Restored **Settings → Calendar → Calendar preview properties** as a single per-view list of real database fields (for example Date or columns created manually in the table). Those toggles now affect only database property values shown on calendar cards and never filter or alter the document `todo_list` blocks previewed from templates or rows.
   - Calendar cards continue to render and toggle the `todo_list` blocks stored in each row's document and compute the completion ring from those document blocks. Existing template rows and empty pages stay document-first pages in Calendar view. Demo cleanup removed the mistakenly created Habit Tracker columns Deporte, Dieta, Escribir, Leer, Meditar, Pasos, Progress, Rezar, and comerrrr, and pruned invalid calendar preview field references.

25. **Protect calendar date properties from deletion (2026-12-27).**
   - Added a calendar-field guard for property deletion: while any Calendar view is active, the Date property used by that Calendar view cannot be deleted, and the last Date property cannot be deleted while a Calendar view exists. The delete confirmation explains why the deletion is blocked and disables the Delete button; the deletion dispatch also re-checks the guard and shows an error toast as a safety net.
   - Restored the accidentally deleted Date property in the demo Habit Tracker database (with its view visibility settings) and recovered available Date cell values, including assigning the creation day to recent test rows.

26. **Right-click context menus across RedFlowy objects (2026-12-27).**
   - Added reusable viewport-positioned context menus for calendar events, database rows, sidebar pages/spaces, database view tabs, and database property headers. Calendar week/day cards, month chips, day-panel cards, and the No Date calendar list expose **Open page**, **Duplicate**, **Copy link**, and **Delete** directly on right-click, so a calendar page can be removed without opening it first; virtual daily template previews expose **Create page from template**, **Open template page**, and **Copy template link**.
   - Right-clicking table rows, board cards, list rows, and gallery cards opens the same row actions menu; right-clicking calendar day columns opens the Add page panel at the cursor. Already-existing page/space and database view/property menus are now reachable via right-click as well (rename, icon, duplicate, move, delete, column edit/insert/hide/clear/delete). Text editing inputs keep their native context menu where applicable.

27. **Emoji and uploaded icons for database views (2026-12-27).**
   - Database view **Change icon** now offers the full icon picker with **Emoji**, **Icon** (Streamline), and **Upload** tabs, including custom image upload, matching page and space icon options. View tabs now render the chosen custom emoji, uploaded image, or Streamline icon instead of always showing the layout icon (falling back to the layout icon when no custom icon is set).

28. **Context menu additions for configurable buttons and list rows (2026-12-27).**
   - Configurable document **Button** blocks now have a right-click context menu with **Run button**, **Configure button** (opens its action editor), **Duplicate button**, **Copy link to button**, and **Delete button**; edit/delete actions respect read-only mode.
   - Database row context menus (including **List** view rows and the calendar's No Date list) now also include **Open in new tab** alongside Open page, Duplicate, Copy link, and Delete, giving list items the full row action set.

29. **Reliable row context menus in List and all database layouts (2026-12-27).**
   - Moved database row/event/button context-menu handling to the capture phase and removed editable-target exclusions for row menus, so right-clicking any cell or child element inside a List row, board card, gallery card, table row, calendar event, or configurable button reliably opens the custom menu instead of being swallowed by inputs/contenteditable cells or native menus. Verified List rows in Tareas, Notas, and Habit Tracker show the full action menu.

30. **Live calendar body previews with compact text clamping and safe table titles (2026-12-27).**
   - Row document previews (including newly created **Empty page** entries) now reload reactively when the row document is opened or created, so text typed inside a page appears in its calendar card without refreshing. Calendar cards preview paragraph text and document blocks with line clamping, single-line checkbox labels, a maximum of eight blocks plus a `... N more` indicator, and single-line ellipsized titles so content never makes titles wrap vertically.
   - Table/list text cells no longer break titles letter-by-letter in narrow columns: unwrapped text truncates with ellipsis, wrapped cell text only wraps at normal word boundaries, and primary-cell flex containers can shrink correctly.

31. **Database UX phases: List grouping, row detail visibility, Board sort/templates/polish (2026-12-27).**
   - Phase 1: List settings now expose Group By (Select, MultiSelect, Checkbox) with a **None** option; grouped List renders vertical collapsible sections using the existing grouping selector, respects `hide_ungrouped_column`, labels the empty bucket `No <field>`, and adds a `+ New` action per group using `useNewRowDispatch({ cellsData: { [groupFieldId]: columnId } })`. Row detail honors `FieldVisibility.HideWhenEmpty` by grouping empty fields with `AlwaysHidden` behind the unchanged `RowSwitchFieldsHidden` toggle. Board now exposes the existing Sort toolbar action; ordering uses the existing view sorts before grouping without touching drag and drop.
   - Phase 2: Added a top-bar **New** split button with a template dropdown for Grid/Board/List/Gallery. Row templates are stored as backward-compatible JSON under `view.layout_settings.row_templates` (missing/invalid data is ignored) and define a name, optional default title, and `cellsData` property map. Template creation applies view filters first and then overrides with template values, preserving existing direct-click blank row creation.
   - Phase 3: Board visual polish only: rounded tinted group columns derived from Select option colors, rounded bordered cards and headers, consistent column spacing, and an integrated `+ New` card button.

32. **Notion import: inline linked databases and accurate CSV view mapping (2026-12-28).**
   - Fixed Notion CSV view-to-database resolution in `services/server/libs/collab-importer/src/notion/importer.rs`: partial view CSVs now match `*_all.csv` databases by trimmed header names and per-column row values instead of unordered cell sets, and ambiguous empty/filtered views inherit context from sibling CSVs in their page export directory. Previously empty views (Archive, Inbox, Tareas, Proyectos, Panel de notas child views, etc.) could all match the last database walked (`Temas`).
   - Updated `services/server/libs/collab-importer/src/notion/page.rs` so Markdown links to linked database views (partial CSVs whose id differs from the database page id) become real inline `grid` database blocks referenced by the imported database view id, instead of paragraph mention links; links to database pages themselves (for example the `Bases de datos` index) stay page links. The conversion runs after link/resource resolution and rebuilds the document collab from the converted `DocumentData`.
   - Applied the same conversion to the existing demo import pages (Segundo Cerebro, Panel de notas and its child views, Inbox, Tareas, Archivo, Proyectos, Eventos, Libros, etc.) with corrected database targets, preserving all other document blocks, database views and user rows. Verified Segundo Cerebro renders four inline databases (Projects, Areas, Notas, Archive), Panel de notas renders three inline databases plus its navigation links, and Inbox/Tareas/Archivo render their inline databases with native view tabs and New menus.
   - Notion's Markdown/CSV export does not serialize view layout, filters, card settings or New-menu templates; imported inline databases use RedFlowy's native database views and menus. Ambiguous empty filtered views are mapped by header/context heuristics (Segundo Cerebro's Archive view maps to the Proyectos database).

33. **Independent saved database views and Notion-style view management (2026-12-28).**
   - Each database view tab is now an independent saved view with its own name, icon, layout, filters, sorts, visible properties/field settings, grouping, calculations, row/field order, row templates and layout settings. The shared database view-creation dispatcher now deep-clones nested Yjs maps/arrays instead of sharing them between views, so duplicating or copying settings from a source view produces an isolated configuration; schema and row add/delete operations still fan out to every view so rows remain visible across tabs.
   - Replaced the flat `+` menu with a Notion-style **New view** panel offering layout cards (Table, Board, Calendar, List, Gallery), a custom view name, and an optional **Copy settings from** existing view. Each tab context menu now also exposes **Duplicate view** (copies full configuration and folder icon/extra metadata, selects and scrolls to the new tab) and **Edit view** (rename and change layout in a dialog).
   - Fixed per-layout database settings: Grid/Calendar/Gallery settings show the actual active layout and only show Calendar controls in Calendar views; List and Board settings now include the same New/Delete property dialogs; Layout switching reflects the active layout and uses localized labels/icons. Row document loading now includes the active view's row order in addition to the primary view's order.
   - View selection after creating or duplicating a view now waits until the refreshed folder outline includes the new tab before switching the URL, avoiding a race where the tab quickly reverted to the first view. Board/Calendar defaults are created directly as fresh Yjs maps on the target view and cloned source layout settings are detected from the integrated source view, so blank Board/Calendar views and copied Calendar/Board settings persist correctly (including numeric layout settings cloned from bigint-backed Yjs values).
   - Notion importer behavior is unchanged (its CSV/Markdown export carries no saved-view metadata): imported databases use these native independent views and management menus with existing layout hints preserved. Added unit tests for nested Yjs view cloning and the AddViewPanel creation/copy flow, and verified on the demo dataset against a local production build: custom-name creation, copy-settings from Board and Calendar views, blank Board/Calendar defaults, per-view hidden properties/filters/sorts/grouping isolation, layout switching, edit-dialog rename, duplicate config/icon/extra metadata, deletion, Calendar-only settings, and smoke rendering of all existing layouts without errors.

34. **Quick capture templates, database record sections, draggable views and Notion media support (2026-12-29).**
   - Fixed quick-capture button actions (`create_page` buttons on the dashboard) leaving database row pages stuck on the body loading skeleton: row documents that were synced to the server are no longer evicted from the in-memory row-doc cache during navigation, and database row pages explicitly load an opened row id even before its row order update arrives. Button actions can now reference a **Template** row (`templateRowId`); creating a page clones its cell values, icon/cover metadata and copies its document blocks after the new row document is created. The button configuration popover exposes a Template row selector. On the demo dataset, **Nuevo Proyecto** now starts from the imported New Project template row (including its body headings and inline databases) and **Nueva Referencia** starts from the imported reference template row (prefilled properties).
   - Distinguished database record pages from standalone document pages in row detail: standalone documents remain title + body only, while database records render configurable **Properties**, **Relations** and **Discussions** sections above the body. Properties can be configured per view by property as always visible, hide when empty, or collapsed by default behind a `Show N more properties` toggle. Relations render linked records as clickable links with an Add relation popover. Discussions are stored per row in Yjs with threads, replies and configurable expanded/minimized/hidden presentation. A new **Row layout** dialog in every database view's settings saves these options under `view.layout_settings.row_layout`, so they apply to all records of that view; Calendar views keep hiding database properties/relations in row detail. New English translation keys cover the new UI.
   - Database view tabs can be reordered by pressing and dragging horizontally. The order is persisted in the database Yjs map under `view_orders` and applied by the database views selector for all layouts, with pointer-based drag feedback and no interference with clicking or context menus.
   - Notion media support: verified that the standard Notion Markdown/CSV ZIP export used for import contains no page icons or covers (nor image files in this export), so icons/covers cannot be reconstructed from those export files. Embedded page images/files are imported when present; the importer now recognizes additional image formats (`gif`, `webp`, `svg`, `bmp`, `avif`) and percent-decodes Markdown image paths before matching exported files. Added Jest tests for row-layout/view-order parsing and a Rust importer test for extended image resource collection.

35. **Row-layout shortcut, Notion relation import and inline-database row fix (2026-12-30).**
   - Made collapsed properties directly configurable from a record page: the record's Properties section now has a row-layout settings button that opens the same **Row layout** dialog used by database view settings. Setting a property to **Collapsed by default** hides it behind the `Show N more properties` toggle (and **Hide when empty** collapses only empty values), applying to every record in that view.
   - Improved Notion relation compatibility: the Notion CSV importer now detects relation columns from relation-link cell shapes and from headers matching sibling exported databases/pages (including singular/plural and Spanish/English aliases such as Notas/Notes, Tareas/Tasks/Sub-Task, Proyectos/Projects, Eventos/Meetings), converts those columns from empty URL fields to `Relation` fields and wires self-relations to the current database id; cross-database targets can be chosen from the relation picker. Existing Notion-like relation columns in the demo databases were migrated to real Relation properties with their target database ids, so the **Relations** section now renders the relation fields with clickable links and `Add <field>` relation pickers.
   - Fixed inline database blocks rendered inside a database row document inheriting the outer record's `rowId`, which caused nested inline databases to render extra copies of Properties/Relations/Discussions sections. Inline Database blocks now clear `rowId` so they render their normal views inside record bodies.
   - Restyled the record **Relations** section as a compact inline ribbon matching the reference: a plain `Relations` label followed by inline clickable relation chips and `Add <property>` actions with per-target property icons (note, checklist, calendar, project, goal, area, reference, highlight, topic), without per-property headings, card backgrounds, or empty-state rows. The demo Tareas relation set was curated to its three Notion relation properties (Evento, Notas, Sub-Task) while other fields remain regular properties.
   - Added a right-click context menu on relation properties with **Rename**, **Edit property** (property icon picker, name and related database target), **Delete property** and **Customize layout** actions, matching Notion's relation property controls.

36. **Notion view import improvements and private demo view restoration (2026-12-30).**
   - Notion's Markdown/CSV export only carries one CSV per database (plus `*_all.csv`) and linked-view partial CSVs without view names, layouts, filters, sorts, grouping or icons. The importer now uses the exported view CSV's column subset to mark properties missing from that view as hidden in the imported database view, and names the imported view after the database instead of leaving it untitled. Relation-field detection and template-row support from the previous commits remain active.
   - Recreated the missing demo database views privately (demo data only, not committed to the repository): Tareas now has **Hoy, Pronto, Siguiente Paso, Esperando, Logbook, Todas tareas** with List/Board layouts, date/status filters, sorting, Contexto board grouping and view icons; Proyectos has **Entrega, Timeline, Status, Prioridad, Urgente, Proyectos** with List/Calendar/Board layouts, Status/Prioridad grouping, date/priority filters, sorting and icons; Habit Tracker now exposes only its Calendar view. The demo Contexto/Status/Prioridad fields were converted to Select fields where needed for grouping/filtering.
   - Missing data that cannot be recovered from the Notion export (would require Notion API/OAuth or a richer export): view names/order/icons, layout type (Timeline/Gallery/etc.), per-view filters/sorts/grouping options, board/calendar/card settings, view-specific hidden/collapsed property state (except the single exported view's column subset), row templates/New-menu settings, page icons/covers and discussions/comments.

37. **Notion API import and native Timeline/Gantt database layout (2026-12-30).**
   - Added server-backed **Import from Notion API** in `services/server/libs/collab-importer/src/notion_api.rs` and `/api/import/notion` + `/api/import/notion/preview`. The endpoint validates the integration token, traverses the selected Notion root page (pages, nested blocks, child pages, inline/linked database blocks), reads Notion Views API 2026-12-01 metadata (layout, filters, sorts, grouping, visible properties, calendar/timeline settings and widths) and data source schemas/rows, then prepares a standard import ZIP plus a private `.redflowy-notion.json` sidecar before handing off to the existing worker import pipeline. Credentials are used only in the request and never logged or stored in the repository/workspace data. The web import dialog gains a **Import from Notion API** tab with token/client ID/root fields, a **Preview** action showing root title, page/database/saved-view counts and layout breakdown, and an **Import workspace** action; all new UI text is English.
   - Extended `services/server/libs/collab-importer/src/notion` with sidecar-driven fidelity while keeping ordinary Notion ZIP imports unchanged: database field types and select/status option names/colors are imported from the schema; saved views become independent tabs with names, layouts (Table, Board, Calendar, List, Gallery, Timeline), filters, sorts, board grouping, visible/hidden properties and widths, calendar/timeline settings, and persisted view order; canonical database pages are grouped under an existing **Bases de datos/Databases** hub page (or a synthesized Databases page) and inline database blocks are recreated on the pages that contained them; page emoji/URL icons and cover images are applied to folder views; page Markdown now covers headings, lists, to-dos, code, quotes, callouts, dividers, tables, bookmarks, images/files, equations and columns, and includes row document bodies.
   - Added a real **Timeline/Gantt** database layout (`DatabaseViewLayout.Timeline = 5`) with a horizontal time scale (day/week/month/quarter zoom), left task list, date-range bars from start/end values, today marker, per-view date property selector, clickable rows/bars with row context menus, and view settings in the database menu. Timeline view creation/copying seeds `layout_settings.5`; switching layouts preserves config; deleting a Date property used by a Timeline view is blocked with an explanatory message. The Notion importer maps Notion `timeline` views, date property, zoom preference and table preference into this layout. Added Rust tests for Notion filter/timeline/markdown translation and sidecar layout codes.

No proprietary or commercial AppFlowy code was copied. No upstream source file
outside the paths listed above was removed, except AppFlowy-branded logo assets
that were replaced in place (or renamed as noted) and the unused upstream logo
images under `doc/imgs/` (`appflowy-logo-*.svg`, `appflowy_title_and_logo.png`,
`howtostar.gif`), removed to avoid using upstream trademarks.
