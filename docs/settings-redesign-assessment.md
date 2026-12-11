# Settings redesign: Phase 0 assessment

Status: **Phases 1–4 built** (branch `feat/settings-redesign`): the overview and its search (with a Settings group in Ctrl K), ten category pages including Data & privacy and About, the §3 and §4 fixes, browser tests, and the docs; see §10. Phase 0 was approved with the §6 categories; the §11 decisions were taken as: About without links, settings in Ctrl K, unsaved Region & units changes dropped on leaving as before, Stitch screens made by Claude. This audits every setting AutoMate has, wherever it lives, and proposes how Settings should be organised. Code read: `main` at `43907ec` (the unmerged offline branches don't touch Settings, apart from one browser test noted in §9).

## 1. Settings inventory

Abbreviations:

- **Stored:**
  - `prefs` is the `user_preferences` row, created on first change; an account without a row gets the defaults.
  - `users` is the user row.
  - **device** is the browser only.
- **Saves:**
  - **instant** saves on change.
  - **blur** saves when the field loses focus.
  - **draft** saves with a Save button.
  - **dialog** saves from a dialog.
- **Use:** how often people need it. **common**, or **rare** (advanced or one-off).

### 1.1 On the Settings page (`/settings`, `features/settings/route.tsx`)

| #   | Setting                       | Card now              | What it does                                                                                                     | Stored, default                                                                                                       | Saves               | Validation and dependencies                                                                                                                                           | Use    |
| --- | ----------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | Name                          | Profile               | The name on the account and in emails                                                                            | `users.name`                                                                                                          | dialog              | `nameSchema`: trimmed, at least 2 characters. `PATCH /users/me`                                                                                                       | rare   |
| 2   | Profile photo                 | Profile               | Add, change or remove the avatar                                                                                 | `users.avatar_key` (storage object)                                                                                   | instant             | JPEG, PNG or WebP up to 5 MB, shrunk in the browser, magic bytes checked. One pending upload slot per user                                                            | rare   |
| 3   | Email                         | Profile               | Change the sign-in address                                                                                       | `users.email`                                                                                                         | dialog (two steps)  | New email and current password, then a 6-digit code from the new inbox. `409` if taken; rate-limited; the old address is told                                         | rare   |
| 4   | Theme                         | Preferences           | Dark, Light or System                                                                                            | `prefs.theme`, `DARK`; also `automate.theme` on the device                                                            | instant             | Applied at once and once per sign-in (`PreferenceSync`). Also in the header and the user menu (#38)                                                                   | common |
| 5   | Default vehicle               | Preferences           | The vehicle opened first after signing in                                                                        | `prefs.default_vehicle_id`, none (the first vehicle)                                                                  | instant             | Must be the user's own vehicle; cleared when that vehicle is deleted. Applied only when this device has no active vehicle yet (#39)                                   | rare   |
| 6   | Record fill-up locations      | Preferences           | The fuel form asks for the position when it opens, for the Stations map; off, only when the person taps          | `prefs.fuel_location`, on                                                                                             | instant             | Also needs the browser's location permission, which is separate                                                                                                       | rare   |
| 7   | Number format                 | Regional format       | How numbers and money are written                                                                                | `prefs.locale`, `en-IN`                                                                                               | draft               | `SUPPORTED_LOCALES`. Shown as language names ("English (India)"), which reads like a language choice                                                                  | rare   |
| 8   | Currency                      | Regional format       | What every amount is in                                                                                          | `prefs.currency`, `INR`                                                                                               | draft and a confirm | `SUPPORTED_CURRENCIES` (two decimals only). Relabels amounts and never converts; confirmed first ("₹10,000.00 becomes $10,000.00")                                    | rare   |
| 9   | Distance                      | Regional format       | km or miles                                                                                                      | `prefs.distance_unit`, `KM`                                                                                           | draft               | Display and input only; stored in km                                                                                                                                  | rare   |
| 10  | Fuel volume                   | Regional format       | Litres, US or imperial gallons                                                                                   | `prefs.volume_unit`, `L`                                                                                              | draft               | CNG stays in kg and electric in kWh; stored in litres                                                                                                                 | rare   |
| 11  | Fuel economy                  | Regional format       | km/L, MPG (US), MPG (UK), L/100 km                                                                               | `prefs.efficiency_unit`, `KM_PER_L`                                                                                   | draft               | Display only                                                                                                                                                          | rare   |
| 12  | Date format                   | Regional format       | DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD                                                                               | `prefs.date_format`, `DMY`                                                                                            | draft               | Display and input                                                                                                                                                     | rare   |
| 13  | Time zone                     | Regional format       | The account's clock                                                                                              | `prefs.time_zone`, `Asia/Kolkata`                                                                                     | draft               | IANA zones only (searchable; old names shown by their current ones). Decides "today", periods, month buckets, quiet hours, the 8:00 email and transfer expiry         | rare   |
| 14  | Language                      | Regional format       | Shown as "English": not a setting                                                                                | —                                                                                                                     | —                   | Only English exists ([i18n.md](architecture/i18n.md))                                                                                                                 | —      |
| 15  | Reset to India defaults       | Regional format       | Puts the draft back to `DEFAULT_REGIONAL`                                                                        | —                                                                                                                     | draft               | Still needs Save                                                                                                                                                      | rare   |
| 16  | Notifications (master switch) | Reminders & alerts    | Off means no reminders at all                                                                                    | `prefs.notify_enabled`, on                                                                                            | instant             | Disables #17–#22, push (#23) and email (#24); quiet hours and timing stay editable                                                                                    | common |
| 17  | Document expiry               | Reminders & alerts    | Before RC, insurance, PUC and other papers expire                                                                | `prefs.notify_documents`, on                                                                                          | instant             | Each document's own reminder days decide when                                                                                                                         | common |
| 18  | Service due                   | Reminders & alerts    | By date or km, whichever comes first                                                                             | `prefs.notify_maintenance`, on                                                                                        | instant             | —                                                                                                                                                                     | common |
| 19  | Recurring payments & EMIs     | Reminders & alerts    | When a payment is due and when it's overdue                                                                      | `prefs.notify_payments`, on                                                                                           | instant             | —                                                                                                                                                                     | common |
| 20  | Trip reminders                | Reminders & alerts    | Before a planned trip                                                                                            | `prefs.notify_trips`, on                                                                                              | instant             | —                                                                                                                                                                     | common |
| 21  | Mileage drops                 | Reminders & alerts    | A full tank well below the vehicle's average                                                                     | `prefs.notify_fuel`, on                                                                                               | instant             | —                                                                                                                                                                     | common |
| 22  | Monthly summary               | Reminders & alerts    | In-app summary of last month's running cost on the 1st                                                           | `prefs.notify_monthly_summary`, **off**                                                                               | instant             | —                                                                                                                                                                     | common |
| 23  | Push to this device           | Reminders & alerts    | Web Push on this browser                                                                                         | A `PushSubscription` row per device                                                                                   | instant             | Needs browser support, the server's push keys and the browser's permission. Disabled with the reason when any is missing. Per device, not per account                 | common |
| 24  | Daily email                   | Reminders & alerts    | One email around 8:00 on the account's clock when something urgent or due is new; shows when the last one went   | `prefs.notify_email`, **off**, plus `notify_email_since`                                                              | instant             | Turning it on never sends a backlog. Each email's unsubscribe link (#41) turns it off                                                                                 | common |
| 25  | Quiet hours                   | Reminders & alerts    | No pushes between two times; they arrive when it ends                                                            | `prefs.quiet_start` and `quiet_end`, off (22:00–07:00 when turned on)                                                 | instant / blur      | `HH:MM`, start ≠ end; the account's time zone. Push only (email and inbox unaffected)                                                                                 | rare   |
| 26  | Reminder timing               | Reminders & alerts    | Defaults for new records: document reminder days, payment reminder days, service lead days and distance          | `prefs.document_reminder_days` [30, 7, 1], `payment_reminder_days` 3, `service_lead_days` 30, `service_lead_km` 1,000 | blur                | Document days: 1–5 values, 0–365. Payments 0–60. Service 0–365 days and 0–50,000 km, shown in the account's unit. A bad value snaps back. A record's own setting wins | rare   |
| 27  | Calendar feed                 | Calendar feed         | A private `.ics` link for Google or Apple Calendar: create it, get a new one, or turn it off                     | `prefs.calendar_feed_token_hash` (SHA-256 only), created and last-fetched times                                       | instant and confirm | The link is shown once, right after it's made. New link and turn off are confirmed. Feed fetches are rate-limited                                                     | rare   |
| 28  | Quick-add links               | Quick-add links       | Links that open a new-record form (for Siri Shortcuts or a home-screen icon), for the active or a chosen vehicle | Not stored (built in the browser)                                                                                     | —                   | Needs a vehicle; the links carry no token. Siri steps in an accordion, open on phones                                                                                 | rare   |
| 29  | Password                      | Security              | Change it                                                                                                        | Password hash                                                                                                         | dialog              | Current password checked; the sign-up rule; can't be the same or a breached one. Signs other devices out and emails a notice                                          | rare   |
| 30  | Signed-in devices             | Security              | List, sign one out, or sign out of all other devices                                                             | Refresh sessions                                                                                                      | instant             | Paginated. "This device" can't be signed out from the list. "All other devices" shows only with more than one                                                         | rare   |
| 31  | Your data                     | Your data             | Link to Backup & Export                                                                                          | —                                                                                                                     | —                   | —                                                                                                                                                                     | rare   |
| 32  | Sign out                      | Account (danger card) | Sign out of this device                                                                                          | —                                                                                                                     | instant             | With offline support on and changes waiting, a dialog asks first (sync, or sign out and delete them)                                                                  | common |
| 33  | Sign out everywhere           | Account (danger card) | Every device, this one included                                                                                  | —                                                                                                                     | confirm             | Changes waiting on this device stay on it                                                                                                                             | rare   |
| 34  | Delete account                | Account (danger card) | The account and everything in it, files included                                                                 | —                                                                                                                     | dialog              | Password plus typing `DELETE`; suggests a backup first; no undo                                                                                                       | rare   |

### 1.2 Elsewhere in the app

| #   | Setting or control               | Where                                                                                            | What it does                                                                                                | Stored                                                       | Keep it there?                                                                                 |
| --- | -------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| 35  | Sync centre                      | `/settings/sync`, reached from the user menu, the header's sync status and "figures as of" lines | Offline status, last synced, offline copies, storage used, what's waiting or needs review, Sync now, Reload | Device (IndexedDB); not a setting                            | Becomes a Settings category (§6)                                                               |
| 36  | Keep me signed in on this device | Login page                                                                                       | A persistent session; turns offline use on for that device                                                  | Session                                                      | Yes: it's a sign-in choice. Settings explains it (Offline & sync)                              |
| 37  | Dashboard layout                 | Dashboard → Customise                                                                            | Section order and visibility; dismissed action items                                                        | `prefs.dashboard`, `prefs.dashboard_dismissed`               | Yes, edited in place ([settings.md](architecture/settings.md) says so). Search can point to it |
| 38  | Theme shortcuts                  | Header toggle (desktop), user menu                                                               | The same theme as #4                                                                                        | Same as #4                                                   | Yes: shortcuts to one stored value, not a second setting                                       |
| 39  | Active vehicle                   | Sidebar vehicle selector                                                                         | Which vehicle every page shows now                                                                          | Device (`automate.active-vehicle`)                           | Yes. Not a setting, but people confuse it with #5                                              |
| 40  | Per-record reminders             | Each document, maintenance schedule, recurring payment; your own reminders                       | When that record reminds                                                                                    | On the record                                                | Yes: #26 only sets defaults                                                                    |
| 41  | Unsubscribe from the daily email | `/unsubscribe` (link in each email; works signed out)                                            | Turns #24 off after a button press                                                                          | `prefs.notify_email`                                         | Yes                                                                                            |
| 42  | Expense categories               | Expenses → Categories                                                                            | The account's categories                                                                                    | API                                                          | Yes: module data, not a preference                                                             |
| 43  | Diagnostics on this device       | Diagnostics                                                                                      | "I'm parked" confirmation remembered; hidden live readings                                                  | Device (`automate.diagnostics`, `automate.diagnostics.live`) | Yes: in-context choices. Adapter pairing is the browser's (Bluetooth/USB)                      |
| 44  | Install hint dismissed           | The install hint card                                                                            | Hides the "add to home screen" hint                                                                         | Device                                                       | Yes. There's no way to bring it back                                                           |
| 45  | Sidebar collapsed                | Sidebar                                                                                          | Collapsed or open                                                                                           | Cookie, 7 days                                               | Yes                                                                                            |
| 46  | Recent searches                  | Search (Ctrl K)                                                                                  | The last searches                                                                                           | Device, cleared on sign-out                                  | Yes                                                                                            |
| 47  | Server and build configuration   | Environment                                                                                      | Offline support (`VITE_OFFLINE`), map tiles, push keys, email provider, `MIN_WEB_CLIENT`                    | Deployment                                                   | Not user settings: never shown as controls                                                     |

Nothing found for maps (no user choice: tiles are server configuration), OBD configuration (nothing is stored), language, accessibility display options (reduced motion follows the device), privacy controls (no tracking, ads or sharing exist), app lock or PIN, support contact, or an About page. The app's build time exists (`__BUILD_ID__`) and its licence is AGPL-3.0.

## 2. Current navigation structure

- **One page, nine stacked cards, about 45 controls:** Profile → Preferences → Regional format → Reminders & alerts → Calendar feed → Quick-add links → Security → Your data → Account. `max-w-5xl`. No sections, anchors or search.
- **Child route:** `/settings/sync` (Sync centre) has its own page and isn't linked from `/settings`.
- **Entry points:**
  - the sidebar (Personal → Settings);
  - the user menu (Settings, Sync centre);
  - the Notifications page ("Preferences");
  - the unsubscribe page ("Open Settings");
  - Backup ("Delete your account (Settings)").

  All go to the top of the long page.

- **Global search (Ctrl K)** matches module titles only. Typing "currency" or "dark mode" finds nothing.
- **Stitch** has screens for the current cards:
  - "Settings & Profile";
  - "Settings — Security & Preferences";
  - "Settings — Regional";
  - "Settings — Calendar & Email";
  - "Settings — Quick-add Links".

  It has no overview, category navigation or search screen.

## 3. Duplicated or confusing settings

1. **Default vehicle vs active vehicle.** One is "first after signing in" (account); the other is "now" (device). Nothing on the page explains it, and changing the sidebar vehicle doesn't change the default.
2. **"Sign out of all other devices" (Security) vs "Sign out everywhere" (Account).** Two near-identical actions in different cards; the difference (this device too) is only in a dialog.
3. **Theme in three places** (Settings, header, user menu). They save one value, so it's not a real duplicate. Keep the shortcuts; Settings is the home.
4. **"Notifications" is a switch here and a module in the sidebar.** The card is titled "Reminders & alerts" but its master switch says "Notifications".
5. **Reminder categories and their timing are split.** The switches list "Service due" and "Recurring payments"; their lead times are a separate block below with different labels ("Payments due", "Service due … or").
6. **Fill-up location sits with Theme and Default vehicle** under "Preferences", though it's about location and privacy.
7. **Quick-add links sit between the calendar and Security.** It's a shortcuts tool, unrelated to either.
8. **"Number format" lists language names.** It reads like a language picker, while "Language: English" sits below as static text in the same grid.
9. **"Sign out" is in the red danger card** beside "Delete account", though signing out isn't destructive.

## 4. Missing descriptions

- **Theme:** "System" follows the device; the header and menu change it too.
- **Default vehicle:** see §3.1.
- **Number format and Date format:** no example beside the select (the preview is further down).
- **Currency:** the "never converted" rule appears only in the confirmation.
- **Time zone:** doesn't say it decides "today", quiet hours and the email time.
- **Notifications master switch:** says what off means only after it's off.
- **Quiet hours:** doesn't say email and the inbox are unaffected.
- **Push to this device:** the browser permission and AutoMate's own switch are mixed in one line.
- **Security emails:** not mentioned. They can't be turned off, which people look for under "email".
- **Signed-in devices:** "Keep me signed in" and offline use aren't mentioned.
- **The km lead time is labelled "or".** A screen reader announces the field as "or" (an accessibility bug).

## 5. Current UX problems

- **Length.** Nine cards in one scroll; on a phone the regional card alone stacks eight fields and a preview, and Quick-add adds eight link rows. Finding "quiet hours" means scrolling past currency and time zones.
- **No search and no way in.** There's no way to search for a setting, and links can't point at one: every entry point lands at the top.
- **Mixed save models side by side.** Most controls save instantly and silently; Regional needs "Save changes"; reminder timing saves on blur and snaps back without a message. On one page these are easy to mistake.
- **Grouping follows how the code is split** (Preferences, Regional, Reminders, Security), not what people look for (my account, my notifications, my units).
- **Sync centre and Backup are outside the page.** Sync is reachable only from menus; Backup is a sidebar module plus a one-line card.
- **The destructive area mixes routine and irreversible actions** (§3.9).
- **On mobile** the Account card's three buttons wrap, and there are no per-section pages (the design guideline lists that as not built).

## 6. Proposed information architecture

There are ten categories, grouped in three lists on the overview. Each is a route under `/settings`, built from the inventory above. **No setting is removed, duplicated or given new behaviour.** Where the brief's starting list has nothing real behind it, the category is merged or left out, and the reason is given below.

| Group | Category                 | Route                     | Contains (inventory #)                                                                                                                                                                                                                                                              |
| ----- | ------------------------ | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| You   | **Account**              | `/settings/account`       | Photo, name, email and verified, member since (1–3); Sign out (32); a separate **Delete account** danger section at the bottom (34)                                                                                                                                                 |
|       | **Security & devices**   | `/settings/security`      | Password (29); signed-in devices with sign out one / all others (30); Sign out everywhere (33), next to "all others" with the difference stated                                                                                                                                     |
| App   | **Region & units**       | `/settings/region`        | The regional card as it is: number format, currency, units, date format, time zone, language (English), preview, reset, Save (7–15)                                                                                                                                                 |
|       | **Appearance**           | `/settings/appearance`    | Theme (4), saying the header and menu change it too                                                                                                                                                                                                                                 |
|       | **Vehicles & shortcuts** | `/settings/vehicles`      | Default vehicle with the active-vehicle explanation (5); record fill-up locations, with the browser's permission explained apart (6); quick-add links (28); a link to Garage to manage vehicles                                                                                     |
|       | **Notifications**        | `/settings/notifications` | Master switch (16); what you're reminded about (17–22); **how**: push on this device, with the browser's permission shown separately from AutoMate's switch (23); daily email, with the unsubscribe link explained and a note that security emails always go (24); quiet hours (25) |
|       | **Reminders & calendar** | `/settings/reminders`     | Reminder timing defaults, labelled per reminder type (26); the calendar feed (27); a link to Notifications → Reminders for your own reminders                                                                                                                                       |
| Data  | **Offline & sync**       | `/settings/sync` (kept)   | The Sync centre as it is (35), plus a line on "Keep me signed in" (36). Shown only when offline support is built in                                                                                                                                                                 |
|       | **Data & privacy**       | `/settings/data`          | Links only, no new controls: Backup & Export (stays its own module); what's kept where (the account; this device: offline copies, theme, recent searches); location only when recorded; the calendar link kept as a hash; no tracking. Delete account links to Account              |
|       | **About**                | `/settings/about`         | The build's date (`__BUILD_ID__`) and the AGPL-3.0 licence. Source, guide and support links only if you give the addresses (§11)                                                                                                                                                    |

Departures from the brief's starting list, and why:

- **Email** is inside Notifications. The backend has one email preference (the daily email) and its unsubscribe page; security emails can't be turned off. A page with one switch would be a dead end.
- **Integrations & devices** isn't a category. There's nothing to configure:
  - maps are server configuration;
  - the OBD adapter is paired by the browser each time, with nothing stored;
  - the calendar belongs with reminders.

  Location and shortcuts go to Vehicles & shortcuts.

- **Vehicle preferences** has only two settings, so it joins Quick-add links (vehicle shortcuts). Vehicle management stays in Garage.
- **General preferences** becomes "Region & units", which says what's in it.
- **Sessions and account deletion** each have one home (Security, Account). Data & privacy links to them rather than repeating the controls.

**The overview** (`/settings`):

- **Header:** title "Settings", a one-line subtitle, and a search field.
- **Account summary row:** avatar, name and email, opening Account.
- **The category list:** three grouped lists, one `Card` each with divided rows. Each row has an icon, name, one-line description and chevron. These are rows in a list, not a card per category.

**Category pages:**

- On phones: a back link to Settings, then the title and description.
- On desktop (≥ 1024 px): a compact category list on the left (sticky) and the page on the right. This is the module's own sub-navigation, not the app sidebar.
- Sections inside a page use one row pattern: label, description, control.

**Search:**

- What it searches: a static catalogue of settings (name, description, keywords, category), filtered in the browser. It never searches user data.
- Results: grouped by category, using the existing `Command` component (keyboard: arrows, Enter, Esc), with a "No settings match" state.
- Choosing a result opens `/settings/<category>#<setting>`, scrolls to the setting and focuses its control.
- Optional: the same catalogue in the global Ctrl K search, as a "Settings" group (§11).

## 7. Behaviour that must be preserved

- **Save models:**
  - instant saves (theme, default vehicle, fill-up location, the switches, push);
  - blur saves (quiet hours times, reminder timing, with snap-back on a bad value and no save when the field is untouched; the km value converted from miles without drift);
  - the regional draft with preview, Save, "No changes", reset and the currency confirmation.
- **Theme:** applied at once, and once per sign-in (`PreferenceSync`).
- **Default vehicle:** applied only when the device has no active vehicle.
- **The master switch** disables the category switches, push and email, but not quiet hours or timing.
- **Push:** its disabled reasons (not supported, not set up on the server, blocked).
- **Daily email:** "Last sent" / "None sent yet".
- **Calendar link:** shown once and gone once the page is left (category navigation counts as leaving, as now). New link and turn off are confirmed.
- **Security:**
  - email change: two steps, with the code;
  - password change: signs other devices out;
  - device list: paginated; "This device" can't be signed out from it;
  - Sign out: asks first when changes are waiting;
  - Sign out everywhere: confirmed;
  - Delete account: password plus `DELETE`.
- **Every state:**
  - preferences loading (skeleton) and error (retry);
  - devices loading and error;
  - quick-add with no vehicle;
  - Sync centre states.
- **Accessible names the tests and screen readers use:** "Notifications", each reminder label, "Push to this device", "Daily email", "Quiet hours", "Private calendar link", and others.
- **Routes:**
  - `/settings/sync` keeps its address (linked from the header, menus, "figures as of" and the docs);
  - `/settings` keeps working, as the overview;
  - the unsubscribe page keeps working signed out.
- **No API, database or stored value changes.** Every preference keeps its column, default and meaning.

## 8. Proposed component architecture

- **`features/settings/settings-catalog.ts`:**
  - categories: id, title, description, icon, route, group, and an `available()` check for offline and push support;
  - the searchable settings: id, label, description, keywords, category.

  One source for the overview, the desktop list, search, the page titles, and a test that every catalogued setting has its anchor on its page.

- **`features/settings/settings-layout.tsx`:**
  - the category page frame: back link (phones), category list (desktop), `PageHeader` from the catalogue;
  - `Outlet` for the page.
- **`features/settings/route.tsx`:** becomes the overview: account summary, search, grouped category list.
- **`features/settings/pages/<category>-route.tsx`:** one per category. Each composes the existing pieces, moved without behaviour changes:
  - `ProfileCard`, `SecurityCard`, `RegionalCard`, `CalendarFeedCard`, `QuickAddCard`;
  - `PushRow`, `EmailRow`, `QuietHoursRow`, `ReminderTimingRow`;
  - the reminder switches;
  - the account actions split into Sign out and the delete danger zone.
- **`features/settings/components/setting-row.tsx`:** the label, description, control and anchor row that's written out about ten times today. It stays in Settings unless a second module needs it.
- **`features/settings/components/settings-search.tsx`:** `Command` over the catalogue.
- **Router:** the Settings module's children become explicit routes (`account`, `security`, `region`, `appearance`, `vehicles`, `notifications`, `reminders`, `sync`, `data`, `about`) under the layout; unknown paths fall to Not found. Dialogs stay with the page that owns them.
- **No new dependencies:** `Command`, `Card`, `Switch`, `Select`, `Segmented`, `Avatar` and the dialogs are all in the codebase already.

## 9. Migration risks

- **Links into Settings:**
  - Notifications' "Preferences" and the unsubscribe page's "Open Settings" move to `/settings/notifications`;
  - Backup's "Delete your account" moves to `/settings/account#delete`.

  Missing one only lands on the overview, never an error.

- **Tests:**
  - **Unit:** `settings.test.tsx` (14 tests) renders one page. Each test moves to its category's route with its assertions kept.
  - **Browser:** `e2e/security.spec.ts` visits `/settings` (still valid). The offline regression test (not yet merged) clicks "Sign out everywhere" on `/settings`; it moves to `/settings/security` after the offline PRs merge. **Merge order:** the offline PRs first, then this.
- **Unsaved drafts:** leaving Region & units with unsaved changes drops them, as leaving the page does now. Category links make leaving easier. A "Discard changes?" prompt would be new behaviour, so I'll add it only if you want it (§11).
- **The calendar link:** shown once. Switching category loses it, as leaving does now; the warning stays.
- **Offline:** the new pages are route chunks, precached like every other build file; preferences are already kept on the device. The devices list needs a connection, as now.
- **Design source:** Stitch has no overview, category list or search screen. These are created in the Stitch web app first (the MCP can't place screens on this canvas). If that isn't possible, they're built from the existing Settings screens and marked "to design".
- **Design rules to update with it:**
  - the navigation rule says "sub-views are tabs inside the module"; ten categories don't fit in tabs, so the desktop category list is a recorded exception;
  - the M11 "As built" section;
  - `settings.md`.
- **Size:** about 700 lines move into about 10 files. Behaviour is unchanged, so the risk is mostly wiring. It's caught by the moved tests plus one new test per page and for search.

## 10. Implementation phases

Phases follow your brief. The message was cut off at Phase 3 ("Cons…"), so phases after 3 need the rest of it.

1. **Phase 1: information architecture and routing.**
   - Create the Stitch screens: overview, category page (desktop and mobile), search results.
   - The catalogue, the layout and the category routes, each rendering the existing pieces moved unchanged.
   - The overview list (no search yet), the links updated, and `settings.test.tsx` moved to the new routes.
2. **Phase 2: the overview page.**
   - The account summary, the grouped list and search (catalogue, `Command`, grouping, no results, keyboard, anchors and focus).
   - Optionally, the Ctrl K group.
3. **Phase 3: category pages.**
   - The descriptions from §4 and the fixes from §3:
     - default vs active vehicle;
     - the two sign-out-all actions side by side;
     - sign out out of the danger zone;
     - per-type timing labels and the "or" label fixed;
     - push permission explained apart.
   - The row pattern, then Data & privacy and About.
4. **Later phases:** as your brief's remaining phases set out: responsive and accessibility checks, docs (`settings.md`, the design guideline, the skill's navigation rule), browser tests, and the regression run.

## 11. Decisions needed

1. **The categories in §6,** in particular:
   - Email inside Notifications;
   - no Integrations category;
   - Vehicles & shortcuts.
2. **About:** which links to show. Nothing exists in the app today. The AGPL licence expects a link to the source for people using a hosted copy, so a repository address is worth having if the repo can be shared.
3. **Global search:** should settings appear in Ctrl K?
4. **Unsaved regional changes:** keep today's behaviour (dropped on leaving), or ask "Discard changes?".
5. **Stitch:** I create the new screens in the Stitch web app with the browser tools, or you do.
