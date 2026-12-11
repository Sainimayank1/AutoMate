# Settings & personalisation (M11): design

The profile, preferences that follow the account, reminder switches, password, signed-in devices and deleting the account. Product scope: [MODULES.md M11](../MODULES.md#module-11--settings--personalization).

## Structure

`/settings` is an overview (Stitch "Settings — Overview"): a search field, the account summary, then the categories in three groups, each a row leading to its own page. The list lives once, in `features/settings/settings-catalog.ts`: each category's title, description, icon, group and its settings (title, description, search keywords and the id of the element it lives in). The overview, its search, Ctrl K, the category list beside each page and the breadcrumbs all read it. Category pages share one layout (Stitch "Settings — Category"): the category list on the left from `lg`, sticky; on phones the header's back arrow returns to the overview. Inside a page, settings are rows (name and description on the left, control on the right) in titled sections (`settings-rows.tsx`).

**Search** (Stitch "Settings — Search") looks only through the catalogue, on the device: never the user's data, and no request. A setting matches when every word typed appears in its title, description, keywords or its category's title. Matches replace the overview, grouped by category; nothing found says so. The query is kept in `?q=`, so Back returns to it. From the field, ↓ moves into the results, ↑/↓ between them, Enter opens the first and Escape clears. A match opens `/settings/<category>#<setting>`: the layout scrolls to that element once it's on the page (waiting up to 5 s for preferences to load) and moves focus to it. Ctrl K lists up to 5 matching settings under "Settings", from the same catalogue. Adding a setting means adding its catalogue entry and its element id.

| Group | Category             | Address                   | Holds                                                                 |
| ----- | -------------------- | ------------------------- | --------------------------------------------------------------------- |
| You   | Account              | `/settings/account`       | Profile and photo, email change, sign out, delete account             |
| You   | Security & devices   | `/settings/security`      | Change password, signed-in devices, sign out everywhere               |
| App   | Region & units       | `/settings/region`        | The Regional format card                                              |
| App   | Appearance           | `/settings/appearance`    | Theme                                                                 |
| App   | Vehicles & shortcuts | `/settings/vehicles`      | Default vehicle, fill-up locations, quick-add links                   |
| App   | Notifications        | `/settings/notifications` | Reminder switches, push, the daily email, quiet hours                 |
| App   | Reminders & calendar | `/settings/reminders`     | Reminder timing defaults, the calendar feed                           |
| Data  | Sync centre          | `/settings/sync`          | Offline use and the queue on this device (only with `VITE_OFFLINE`)   |
| Data  | Data & privacy       | `/settings/data`          | Backup and export, what's kept where, the way to deleting the account |
| Data  | About                | `/settings/about`         | When this copy was built, the licence                                 |

Links into Settings name the page they mean: the unsubscribe page, the notifications inbox and the daily email lead to Notifications; Backup's "Delete your account" to Account. The assessment behind the structure is `docs/settings-redesign-assessment.md`.

## 1. Rules

- **Profile:** the name, and the email with a "Verified" badge (signing in needs a verified address). Changing the email takes the current password, then a 6-digit code sent to the new address (`409` if it's taken); it changes only when the code is confirmed, and the old address is told ([authentication.md](authentication.md#in-settings)). The photo goes straight to storage like documents (JPEG, PNG or WebP up to 5 MB, magic bytes checked on confirm); the user row keeps only its key (`users.avatar_key`) and every profile response signs a 1-hour link (`avatarUrl`, null without one). Replacing or removing a photo deletes the old object. Every photo slot gets an `avatar_uploads` row before it is signed (one pending slot per user), so an unconfirmed upload is swept and confirm only accepts a slot this user was given.
- **Preferences** (`user_preferences`, created on first change): theme (`DARK` default, `LIGHT`, `SYSTEM`), the default vehicle (must be the user's own; `SetNull` when it's deleted), whether the fuel form records its position when it opens (`fuelLocation`, on by default; [fuel-stations.md](fuel-stations.md)) and the reminder switches. The web applies the theme and default vehicle once per sign-in (`PreferenceSync`); later changes on that device win until the next sign-in. The header's theme toggle saves to the account too.
- **Regional preferences** (`regional`, `RegionalPreferences` in `settings/regional.schema.ts`): locale (number and currency format, from `SUPPORTED_LOCALES`; the app's language stays English: [i18n.md](i18n.md) is the plan for translation), currency (`SUPPORTED_CURRENCIES`, two-decimal ISO 4217 codes only, as money is stored), distance (`KM`, `MI`), fuel volume (`L`, `US_GAL`, `IMP_GAL`; CNG stays kg and electric kWh), fuel economy (`KM_PER_L`, `MPG_US`, `MPG_UK`, `L_PER_100KM`), date format (`DMY`, `MDY`, `YMD`) and an IANA time zone (kept as spelt; offsets such as `+05:30` are refused). Every account is India until it changes them (`DEFAULT_REGIONAL`: en-IN, INR, km, litres, km/L, DD/MM/YYYY, Asia/Kolkata), including accounts without a preferences row. They change how values are **shown and typed, never what's stored**: distances stay km, fuel litres, calendar dates date-only and instants UTC. The currency is what every amount on the account is in: changing it relabels amounts and converts nothing (there is no exchange rate). Display formatting already follows them (`createRegionalFormatter`, [frontend.md §8](frontend.md#8-formatting-regional-preferences)). Fuel, Garage, Maintenance and Trips show and take the account's units: odometers, distances, fuel quantities, prices per litre or gallon, economy and cost per km or mile (kept precise enough to convert without drifting: price per unit to 6 decimals, a tank to 0.1 L, a plan's mileage to 4 and fuel price to 6). Money inputs show the account's currency symbol; Dashboard, Analytics and Expenses show cost per km or mile; text the API writes (notifications, insights, the calendar feed, search, messages, security emails) uses the account's formats (`TextFormat`, `RegionalService`); and "today", periods, month buckets, quiet hours, the 8:00 email and transfer expiry follow its time zone. Moving money between currencies is refused, never converted (vehicle transfer, restore: [backup.md](backup.md)). CSV exports name each column's unit and the account's currency, and imports read them back ([backup.md](backup.md), [expenses.md](expenses.md) §10, [trips.md](trips.md)). Settings changes them in the **Regional format** card (Stitch "Settings — Regional"): a draft with a live preview of sample values, saved together; a new currency is confirmed first ("₹10,000.00 becomes $10,000.00"); "Reset to India defaults" puts the draft back to `DEFAULT_REGIONAL`; the time zone is a searchable list of the browser's IANA zones (ICU's old spellings such as `Asia/Calcutta` shown by their current names). The language stays English. The pump-display scan reads Indian rupee rates per litre, so it shows only for rupees and litres. Empty date fields show the account's pattern (`DATE_PATTERN`), and the daily email and Settings name its clock ("around 8:00 AM India time", "New York time": `clockName`). Place search (`POST /geocode/search`, for trip stops) still looks in India only.
- **Reminder switches:** a master switch (off: no reminders at all) plus documents, maintenance, payments (recurring payments and EMIs), trips, mileage drops and the monthly summary (off by default). Notifications (M10) reads them through `SettingsService.preferences`. Timing stays where it is set today: on each document (`reminderDays`) and each maintenance schedule.
- **Daily reminder email** (`notifications.email`, off by default): turning it on records when (`notify_email_since`), so only what comes up after that is emailed; preferences also return `emailLastSentAt`. Rules in [notifications.md](notifications.md).
- **Calendar feed:** preferences return its status (`calendarFeed`: on, made, last fetched); the link itself is only in the answer that makes it. Rules in [notifications.md](notifications.md).
- **Dashboard preferences** are the dashboard's own "Customise" layout (`dashboard.md`), not repeated here.
- **Password:** the current one is checked; the new one follows the sign-up rule, can't be the same and can't be a known breached password. Changing it signs every other device out (their refresh sessions are deleted, so their access tokens fail on the next request) and emails a notice.
- **Devices:** one row per refresh session, named from the user agent (`modules/auth/device.ts`: "Chrome on Windows", "Safari on iPhone", "Unknown device"), with "This device" for the caller's. Sign out one (`404` if it isn't the user's) or every other one. "Sign out everywhere" (Security & devices, after a confirmation) ends every session, this one included.
- **Delete account:** the password plus the word `DELETE`. The user row is deleted with everything that cascades from it, then its stored files (documents and the photo), then the refresh cookie is cleared. There is no undo.

## 2. API

| Endpoint                                        | Notes                                                                                                                                                                              |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PATCH /users/me`                               | `name`. Returns the profile.                                                                                                                                                       |
| `POST /users/me/email`                          | `email`, `currentPassword`: emails a code to the new address; `202 { email, sent }`.                                                                                               |
| `POST /users/me/email/confirm`                  | `otp`: the email changes; returns the profile.                                                                                                                                     |
| `POST /users/me/avatar/uploads`                 | `contentType`, `size`: an upload slot, as for documents.                                                                                                                           |
| `POST /users/me/avatar/uploads/:fileId/confirm` | Checks the object and returns the profile with the photo.                                                                                                                          |
| `DELETE /users/me/avatar`                       | Removes the photo; returns the profile.                                                                                                                                            |
| `GET` / `PATCH /users/me/preferences`           | Theme, default vehicle, `fuelLocation`, partial `notifications` (incl. `email`), `quietHours`, partial `reminderTiming`, regional; `calendarFeed` and `emailLastSentAt` read-only. |
| `POST` / `DELETE /users/me/calendar-feed`       | Turn the calendar feed on or get a new link (shown once); turn it off.                                                                                                             |
| `POST /auth/password`                           | `currentPassword`, `newPassword`; `204`.                                                                                                                                           |
| `GET /auth/sessions`                            | Paginated devices, the caller's marked `current`.                                                                                                                                  |
| `DELETE /auth/sessions/:id`                     | Signs one device out; `204`.                                                                                                                                                       |
| `POST /auth/sessions/revoke-others`             | `{ signedOut }`.                                                                                                                                                                   |
| `POST /users/me/delete`                         | `password`, `confirm: "DELETE"`; `204` and clears the cookie.                                                                                                                      |
| `POST /auth/logout-all`                         | Every session, this one included; `204` and clears the cookie.                                                                                                                     |

Tested in `test/settings.e2e-spec.ts`, `device.spec.ts` and `settings.test.tsx`.

## 3. Quick-add links

Links that open a new-record form directly, for an iPhone Shortcut ("Hey Siri, Log fuel"), a Home Screen icon or a bookmark. Settings → Vehicles & shortcuts → **Quick-add links** (Stitch "Settings — Quick-add Links", `quick-add-card.tsx`) lists them for one vehicle at a time, with Copy buttons and the Siri steps. They are built from the address the app is served from (`location.origin`), so they follow each deployment, and carry only the form, a vehicle id and a category: never a token or session.

| Form           | Link                       | Parameters                                       |
| -------------- | -------------------------- | ------------------------------------------------ |
| Fill-up        | `/fuel/new`                | `vehicle`                                        |
| Expense        | `/expenses/new`            | `vehicle`, `category`, `from`                    |
| Trip           | `/trips/new`               | `vehicle`, `duplicate`                           |
| Service record | `/maintenance/records/new` | `vehicle`, `schedule`, `inspection`, `faultCode` |

- **`vehicle=<id>`** picks one of the user's vehicles in use (`useRequestedVehicle`). Any other id (deleted, archived, another account's) opens the form for the active vehicle with a notice saying so. Opening a link never changes the active vehicle, and the API checks ownership on save as for any record.
- **`category=`** (expenses) takes a system category key in any case (`DAILY_USAGE.TOLL`) or an alias: `parking`, `toll`, `maintenance`, `repair`, `insurance` (`features/expenses/link-category.ts`). Parking and toll pick their Daily usage subcategory; maintenance and insurance pick the top-level category and leave the subcategory to the user. `fuel` goes to `/fuel/new` with the same vehicle, as fuel expenses come from fill-ups. An unknown, hidden or custom category picks nothing and says so; a link never creates a category.
- **A copy wins:** with `from` (expenses) or `duplicate` (trips) the copy keeps its own vehicle and category, and `vehicle` and `category` are ignored.
- A link only fills the form in: nothing is saved until the user taps Save.
- **Signed out:** sign-in returns to the whole link, query included ([authentication.md](authentication.md#signing-in-and-sessions)).

Examples: `/fuel/new?vehicle=0190d4a2-…`, `/expenses/new?category=parking&vehicle=0190d4a2-…`, `/expenses/new?category=toll`, `/maintenance/records/new?vehicle=0190d4a2-…`.

**On an iPhone** (the card shows the same steps): in the Shortcuts app make a shortcut with the **Open URLs** action and a copied link, and name it ("Log fuel"); Siri runs it by name, and the shortcut's menu adds it to the Home Screen. Back Tap and the Action button can run shortcuts on iPhones that have them.

**Limits:** these are web links, not an iPhone app action (no App Intent). iOS opens them in the default browser, not in the Home Screen web app, and the two keep separate sign-ins, so the first use may ask to sign in there. With the web app and API on different sites, Safari keeps that session only behind the API proxy ([deployment.md §2a](deployment.md#2a-safari-and-the-api-proxy-optional)). A `webapp://` link reported on forums opens the installed app but drops the path, so it isn't used.

Tested in `settings.test.tsx`, the fuel, expense, trip and maintenance tests, `link-category.test.ts`, `auth-pages.test.tsx` and `e2e/quick-add.spec.ts`.

## 4. Not built

Biometric app lock and an app PIN (mobile app only), languages other than English, zero- and three-decimal currencies (JPY, KWD), exchange-rate conversion between currencies, and privacy settings (there is no tracking or sharing to control).
