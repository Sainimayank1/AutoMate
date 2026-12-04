# Diagnostics (OBD-II): design and integration

Live engine data and fault codes read from the car's OBD-II port through a Bluetooth or USB adapter, plus a history of saved scans and repairs linked to codes. Product scope: [MODULES.md M13](../MODULES.md#module-13--diagnostics-obd-ii); look: the `automate-design` skill and the Stitch "Diagnostics" screens (§8). User-facing summary (adapters, browsers, connecting, limits, safety): the README's "Diagnostics (OBD-II)" section.

**Ownership:** Diagnostics owns diagnostic scans and their codes (phase 4). The talking to the car happens on the user's device; the API never relays adapter traffic. It never creates maintenance records or expenses on its own: a repair is logged in Maintenance, by the user, from a code (phase 5).

## 1. Rules

- **Read-only.** Only the standard services 01 (current data), 02 (freeze frame), 03 / 07 / 0A (stored, pending, permanent codes) and 09 (vehicle information, for the VIN check) are ever sent, plus a fixed list of ELM327 set-up commands. `elm327.ts` refuses anything else **before it reaches the adapter** (`COMMAND_BLOCKED`), so service 04 (clear codes), ECU coding, actuator tests, security access, bus monitoring and raw frames can't be sent. There is no "Clear codes" anywhere.
- **Truthful readings.** A value is shown only for a valid reply from the car. Unsupported, unavailable (no answer), invalid (wrong mode, PID or length, or outside the plausible range) and stale readings show "—" with the reason, never 0. Zero RPM appears only when the ECU said 0.
- **Simulated data is never real data.** The simulator exists only in development builds (`import.meta.env.DEV`), every screen shows a "Simulated adapter" banner while it's connected, nothing from it is saved, and the API's transport field has no simulated value.
- **Parked use.** The first connect asks the user to confirm they're parked with the ignition on; live data pauses while the car reports a speed above 0 (phase 2). Copy never suggests handling the phone or the adapter while driving.
- **Honest scope.** Generic OBD-II covers emissions-related data. Manufacturer-specific systems may not answer. Electric vehicles mostly don't support it; for hybrids it says nothing about the high-voltage battery or inverter. PID 42 is **control module voltage**, not battery voltage; the adapter's own reading (`ATRV`) is shown apart as "Voltage at the OBD port (adapter)".
- **Adapter version is self-reported.** Clones claim versions they aren't ("v1.5" never existed); the UI says "reports ELM327 v1.5" and never relies on it.

## 2. Platforms

The web app uses the browser's own Bluetooth and serial access. No native shell.

| Platform                                          | BLE adapters (Web Bluetooth) | Classic Bluetooth adapters (Web Serial, RFCOMM)    | USB cable (Web Serial) |
| ------------------------------------------------- | ---------------------------- | -------------------------------------------------- | ---------------------- |
| Chrome Android (6+)                               | Yes                          | Yes, Chrome 138+, paired in Android settings first | No                     |
| Chrome / Edge desktop (Windows, macOS, ChromeOS)  | Yes                          | Yes, Chrome 117+, paired                           | Yes                    |
| Chrome Linux                                      | Behind a flag                | Yes                                                | Yes                    |
| Firefox, Safari, any iOS browser, Android WebView | No                           | No                                                 | No                     |

- HTTPS and a tap are required to open the browser's device list. The browser doesn't remember the adapter across visits yet (`getDevices` is still behind a flag), so it is chosen again after a reload.
- Wi-Fi adapters can't be reached from a web page (raw TCP).
- **Later, only if needed:** a Capacitor shell around the same build adds native transports behind the same `ObdTransport` interface: Android Classic and BLE, iOS BLE only (Classic needs Apple's MFi programme).
- `bluetooth=(self), serial=(self)` are listed in the Permissions-Policy (`apps/web/public/_headers`, `deploy/Caddyfile`).

## 3. Adapters

- **BLE:** the adapter must use one of the GATT layouts in `ble-transport.ts` (Web Bluetooth only reaches services named in advance): `FFF0` (notify `FFF1`, write `FFF2`; OBDLink CX and many clones), `FFE0` (`FFE1` for both; HM-10-style clones), `18F0` (notify `2AF0`, write `2AF1`; Vgate iCar Pro BLE). Writes go one at a time, in 20-byte pieces.
- **Classic Bluetooth** (most cheap "ELM327 v1.5 / v2.1" adapters, OBDLink MX+ and LX, Veepeak VP11): the Serial Port Profile through Web Serial, after pairing.
- **USB cables** (desktop): Web Serial at 38,400 baud.
- **To add a transport:** implement `ObdTransport` (`obd/transport.ts`: `write`, `onData`, `onClose`, `close`), add its opener to `OPENERS` in `obd-store.ts` and its availability to `capabilities.ts`. Nothing above the transport changes.
- **To add a BLE layout:** add its service and characteristic UUIDs to `ble-transport.ts` (Web Bluetooth only reaches services named in the request), then §3 above.
- **To add a live sensor (PID):** add an `ObdPid` to `OBD_LIVE_PIDS` (`packages/shared/src/diagnostics/obd-pids.ts`): the service 01 PID, name, unit, data bytes, the SAE J1979 `decode` and its `formula` text, the plausible `min` / `max` (a value outside is invalid, never shown), decimals and how often to read it (`every` 1, 3 or 10). Add a decode test in `obd-pids.test.ts` with a reply from the standard. The live tiles, sensor explorer, freeze frame, saved-scan validation and the "supported sensors" count pick it up; give the simulator a value (`simulator-transport.ts`) if it should show one in development. A new unit needs `ObdUnit` and, if it converts (like speed), `live-format.ts`.

## 4. Layers (web)

| Layer           | Where                                                              | Job                                                                                                                         |
| --------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Transports      | `features/diagnostics/obd/*-transport.ts`                          | Bytes in and out: Web Bluetooth, Web Serial, the development simulator                                                      |
| ELM327 session  | `obd/elm327.ts`                                                    | Set-up, one command at a time (the next only after `>`), timeouts, the allowlist, errors; the connect sequence              |
| Reply parser    | `obd/elm-parse.ts`                                                 | Reply lines → messages per ECU (headers on: CAN 11/29-bit and older protocols), multi-frame assembly, ELM error replies     |
| Connection      | `features/diagnostics/stores/obd-store.ts`                         | One connection at a time, its state for the UI; the transport and session stay outside React                                |
| OBD decoding    | `packages/shared/src/diagnostics`                                  | PID registry and decoders, supported-PID bitmaps, trouble codes, monitor status, freeze frames: pure functions, web and API |
| Code library    | `packages/shared/src/diagnostics/dtc-library.ts`                   | OBDex code titles and the reviewed causes (generated, about 0.5 MB): loaded on demand by `loadDtcLibrary()`                 |
| OBD client      | `obd/obd-client.ts`                                                | Supported-PID discovery (while connecting), reading one PID: the engine ECU's valid answer wins, else why there's none      |
| Live monitor    | `obd/live-monitor.ts`                                              | The polling loop: one PID at a time, by priority, speed-only while moving, ends on stop or a lost session                   |
| Live readings   | `stores/live-store.ts`                                             | Latest reading per PID, two minutes of samples, the measured rate, the sensors the user hid; memory only, never saved       |
| Fault code scan | `obd/dtc-scan.ts`, `stores/scan-store.ts`                          | The scan's steps one after another, each with its outcome; the last scan in memory for its vehicle until the next           |
| Saved scans     | `services/diagnostics-service.ts`, `hooks/use-diagnostic-scans.ts` | Save, list, read, notes and delete through the API; `toScanInput` / `fromSaved` convert between the scan and the saved form |

The connect sequence: `ATZ`, `ATE0`, `ATL0`, `ATS0`, `ATH1`, `ATAT1`, `ATSP0` (automatic protocol search), `ATI` (version), `ATRV` (voltage), `0100` (finds the car; up to 20 s on older protocols), `ATDPN` (the protocol found), then `0120`, `0140`… while an ECU reports the next block of supported PIDs. `UNABLE TO CONNECT` and similar mean the car didn't answer: "turn the ignition on".

## 5. Decisions (Phase 0, approved 04/12/2026)

- Web Bluetooth **and** Web Serial in the first release; a native shell later only on demand.
- A top-level `/diagnostics` module in the Management group (after Maintenance), following the active vehicle, also reachable from the vehicle page and the dashboard.
- Scans are saved only when the user chooses "Save to <vehicle>"; the VIN (service 09) is read to confirm the car before saving and is never stored.
- Code descriptions from OBDex (CC0 data), pinned to one commit, its source and licence recorded with the data. Unknown and manufacturer-specific codes are labelled so, never given a guessed meaning. "Possible causes" only for a reviewed list of about 30 common generic codes, always worded as possibilities. No AI.
- Scans go into the backup and travel with a vehicle transfer.
- Live data pauses while the car is moving. Monitoring session summaries are deferred.

## 6. Phases

1 · Foundation and transports → 2 · Live data → 3 · Fault code scanner → 4 · History (persistence) → 5 · Integrations (dashboard, vehicle page, Maintenance) → 6 · Polish and documentation. Each phase is approved before the next.

**Built:** phase 1: the transports (Web Bluetooth with the three GATT layouts, Web Serial, the development simulator), the ELM327 session (one command at a time, prompt detection, timeouts, cancellation by disconnecting, error classes, the command allowlist), the reply parser (headers, CAN single and multi-frame, older protocols, error replies), protocol detection, the connection store (one connection, the vehicle it belongs to, a lost link detected), browser capability checks, and the Diagnostics page with every connection state (unsupported browser, no secure context, parked-use confirmation, picking, connecting, initialising, searching, connected, failed by cause, connection lost, adapter connected for another vehicle, electric and hybrid notices).

**Built:** phase 2 (live data, `/diagnostics/live`):

- **Sensors:** 15 service 01 PIDs with their SAE J1979 formulas (`OBD_LIVE_PIDS`): engine speed, coolant, vehicle speed, load, throttle, intake air temperature and manifold pressure, mass air flow, short- and long-term fuel trim (bank 1), timing advance, control module voltage (PID 42, apart from the adapter's own `ATRV`), fuel level, ambient air temperature and run time. Each has a plausible range: a decoded value outside it is "invalid", never shown (215 °C coolant is a broken sensor).
- **Every reading has a state:** valid (a number, its ECU and time), unsupported (the car's bitmap doesn't list it: never requested), unavailable (`NO DATA`, no answer, or a negative reply), invalid (garbled, wrong PID, too short or out of range), waiting, and stale (older than 10, 20 or 60 s for PIDs read every 1st, 3rd or 10th cycle). Only valid readings show a number; the rest show "—" with the reason.
- **Several ECUs:** the engine's valid answer (7E8, or 10 on 29-bit CAN and the older protocols) wins; the detail names the ECU.
- **Polling:** one request at a time, the next after the previous reply, so the pace is the adapter's; engine speed, coolant and vehicle speed every cycle; load, throttle, manifold pressure and air flow every 3rd; the rest every 10th. The rate shown is measured over the last five seconds ("≈ 6 readings/s"). Reading stops on Pause, on leaving the page, while the tab is hidden and when the connection ends; sensors the user hides in "Choose sensors" aren't read.
- **Moving:** while the car reports a speed above 0, only the speed is read, once a second, and the page shows "Live data paused: the car reports 24 km/h. It resumes when the car stops." instead of any value. There's no way to resume while moving. A car that doesn't report its speed gets a note to read only while parked.
- **Units:** speed in the account's distance unit (km/h or mph); temperatures in °C.
- **Page:** the status bar (connection, protocol, measured rate, Pause), three `GaugeRing`s (engine speed, coolant, speed), the Sensors card (tiles, search, "Choose sensors"), and the sensor detail (the last two minutes as a chart, the reporting ECU, the PID and the formula) beside the tiles on desktop and in a bottom sheet on mobile.

**Built:** phase 3 (fault codes, `/diagnostics/codes`):

- **The scan** runs six steps in order, each with its outcome (done, not supported by this car, or failed and why), and shows results as they arrive. A step that fails doesn't stop the next; a lost connection marks the remaining steps failed and keeps what was read.
  1. **Check-engine light and readiness** (01 01, per ECU): the light, the code count and the readiness monitors (complete, not complete; unsupported ones left out), for spark or compression ignition. The light counts as on if any ECU says so.
  2. **Stored** (03), **pending** (07) and **permanent** (0A) codes, per ECU. On CAN a count byte follows the service byte; the older protocols send three codes per message, padded with 00 00. `NO DATA` means nothing to report; a negative reply (7F) means the car doesn't support the service (often permanent codes, on cars from before about 2010).
  3. **Freeze frame** (02 02 00, then 02 PID 00 for the live PIDs the reporting ECU supports): the values the car kept when it stored the code. A PID it didn't keep is left out, never 0.
  4. **Since codes were cleared** (PIDs 21, 4D, 31, 4E, 30): distance and time with the light on, and distance, time and warm-ups since codes were last cleared.
- **Each code shows** its title from OBDex, the area and system (SAE J2012 groups: "Powertrain · Ignition system or misfire"), the ECU, how it was reported (stored, pending, permanent), how soon to have it looked at with the reason, the possible causes when it's one of the reviewed codes, and the freeze frame when it set it.
- **How soon** (`dtcUrgency`), from what the car reported only: "Get it checked promptly" for a confirmed misfire (P0300–P0312), overheating (P0217) or low oil pressure (P0524); "Get it checked soon" for any other stored or permanent code, with whether the light is on; "Keep an eye on it" for a pending code. Never "healthy" or "all good": an empty scan reads "No codes reported in this scan".
- **Unknown codes** read "Unknown code: no generic description". Manufacturer-specific ones (P1, P30–P33, B1/B2, C1/C2, U1/U2) read "Manufacturer-specific code: its meaning depends on the car maker", never a guessed meaning.
- **No clearing.** There's no "Clear codes" action anywhere ("Read-only: AutoMate never clears codes"); the Permanent section says the car keeps those until its own checks pass again.
- **The last scan** stays in memory for its vehicle until the next scan, also after disconnecting; a simulated scan keeps the "Simulated adapter" banner.

**Built:** phase 4 (history, `/diagnostics/history` and `/diagnostics/history/:scanId`):

- **Saving** is the user's choice: after a finished scan from a real adapter, the Fault codes tab offers "Save to <vehicle>". A simulated scan never offers it, and the API refuses one (its transport is `BLE` or `SERIAL` only). The scan gets its id when it starts, so a retried save returns the same scan.
- **The VIN check:** after the scan the app reads the VIN (09 02, engine ECU first; letters and digits only, 17 characters, no I, O or Q) and compares it with the vehicle's VIN in Garage (all of it, or its ending when Garage has fewer than 17 characters). No VIN in Garage, no VIN from the car, or a different one asks "Save to <vehicle> anyway?" with the reason. The VIN is never sent to the API or stored.
- **What's stored** (`diagnostic_scans`, its codes in `diagnostic_scan_codes`): when, the adapter's name and self-reported version, the transport, the protocol, the ECUs, the supported PIDs, each step's outcome, the check-engine light and readiness per ECU, the codes (code, stored / pending / permanent, ECU), the freeze frame, the "since codes were cleared" values and the user's notes. The web decodes; the API validates the decoded scan with the same shared schema (`createDiagnosticScanSchema`): known monitor names, values inside each PID's plausible range, well-formed codes and ECU addresses, no code listed twice, not later than now + 24 h. No raw replies, no live samples, no VIN, no adapter identifiers. Code titles aren't stored: they come from the bundled library when shown.
- **Comparison** (`diagnostic-history.ts`, API): a scan is complete for codes when the stored, pending and permanent steps all ended done or not supported. A scan is compared with the latest earlier **complete** scan: codes are New, Still reported or No longer reported. "No longer reported" appears only when the scan itself is complete, and always reads "Not reported in this scan. That alone doesn't mean it's repaired." An incomplete scan says it couldn't read every code list; the first saved scan says there's nothing to compare with yet.
- **Per code over time:** times seen, first and last seen, whether the latest scan reports it, **recurring** (reported, then missing from a complete scan, then reported again) and **scans in a row** (consecutive scans reporting it; an incomplete scan that doesn't report it neither breaks nor extends the run).
- **History page:** saved scans newest first (paginated), each with the light, a Partial badge when a step failed, its codes and what changed ("1 new · 1 no longer reported", "No change since the previous scan", "First saved scan", "Not compared: a code list wasn't read"), and "Codes over time" (paginated, codes in the latest scan first).
- **Scan details:** the adapter line, the summary, "Since the previous scan" (linking to that scan), the codes as on the Fault codes tab, notes, the freeze frame, readiness, "since codes were cleared" and the scan steps. Delete asks first ("Its codes leave the history. This can't be undone.") and is permanent, like other records; deleting the vehicle deletes its scans.
- **API** (`/vehicles/:vehicleId/…`): `GET diagnostic-scans` (paginated, `?code=` filter, each with `changes`), `POST diagnostic-scans` (201; 409 for an archived vehicle or an id used elsewhere), `GET` / `PATCH` (notes only) / `DELETE diagnostic-scans/:id`, `GET diagnostic-codes` (paginated). Scoped to the user and vehicle; another user's scan is 404.
- **Backup and transfer:** scans are a `diagnostics` section of each vehicle in the backup, restored through the same create rules; a vehicle transfer carries them (it uses export and restore).

**Built:** phase 5 (integrations):

- **Observations stay apart from repairs.** Scans and their codes are what the car reported; a repair is a Maintenance service record the user saves. Nothing creates a record on its own, and no code is ever marked repaired.
- **Linking a repair to codes:** a service record has `faultCodes` (up to 10 well-formed codes, none twice; `service_records.fault_codes`, `TEXT[]`). "Log repair" (dashboard, Maintenance overview, scan details, Codes over time) opens Maintenance's "Log service" at `/maintenance/records/new?faultCode=P0301`, prefilled as a Repair, "P0301 repair", Engine diagnostics, with the code linked and the banner "Nothing is saved until you press Save record". The form's "Fault codes" section (shown when codes are linked or the car's saved scans reported any) adds or removes codes from those the saved scans reported. Record details lists its codes with "View in diagnostics". Backup and transfer carry the codes with the record.
- **After a repair** (`diagnostic-history.ts`): a scan counts as after a repair when its day in the account's time zone is later than the record's service date, or the same day and read after the record was saved. A scan's comparison names the repair logged between the previous scan and this one: "Still reported after the repair logged on 02/12/2026." or "Not reported in this scan, after the repair logged on 02/12/2026. One scan alone doesn't confirm the fix." Codes over time gives each code's latest repair with the scans since that could vouch for it (complete, or reporting it): "Repair logged 02/12/2026, scan again to check", "…, not reported in 2 scans since" or "…, reported again since".
- **Dashboard** (`vehicle-status.ts`, source `diagnostics`, state `reported` "Fault code"): the latest saved scan's codes are one item: critical when a code is "Get it checked promptly", a warning when the light is on or a code is confirmed, info for pending codes only. Its action is "Log repair" for a single code, else "View scan". Once every code has a repair logged after the scan, it becomes an info item ("Repair logged for P0301: scan again to check", action "Scan again"); a scan without codes raises nothing. Never "healthy".
- **Vehicle page** (Garage, Overview tab): a Diagnostics card with the latest saved scan, its codes, the light and recurring codes; "Open diagnostics" and "View history" make the vehicle active first (none for an archived vehicle).
- **Maintenance overview:** "From the latest scan" lists the codes the latest saved scan reported, each with how soon to have it checked or its repair line, and "Log repair". Hidden when the latest scan reported none.

**Built:** phase 6 (polish and documentation):

- **Vehicle health** card on the Diagnostics overview: the light, the codes, the latest scan and what changed since the previous one, recurring codes, and the supported sensors ("12 of 15": the connected adapter's for this car, else the latest saved scan's; a simulated adapter never counts). No saved scans: how to get one, "Connect an adapter to see" and "Go to fault codes".
- Every state from the plan is covered: loading, empty, unsupported browser, no secure page, permission denied, no adapter chosen or not an adapter, connection failed or lost, adapter timeout, no answer from the car, partial scan (a step's own outcome), unsupported PID ("Not supported by this car").
- The README's "Diagnostics (OBD-II)" section and this document (adding a transport, a BLE layout, a sensor, a code description source).

## 7. Not built

Notes per code (notes are per scan). Monitoring session summaries (min, max, average) are deferred. Maintenance recommendations from codes beyond "Log repair" (no schedule is changed by a code). Wi-Fi adapters, iOS, manufacturer-specific (enhanced) diagnostics, high-voltage battery data, clearing codes.

## 8. To design

"Diagnostics — Desktop / Mobile" (the connection page, phase 1) exist in Stitch since 04/12/2026 and the page is built from them. Two departures: the mobile bottom nav stays the app's own (Stitch swapped "More" for Diagnostics, which would hide the other modules; Diagnostics lives under More), and a spinner runs beside the connecting text. "Diagnostics — Live data — Desktop / Mobile" (phase 2) exist since 04/12/2026 and the Live data tab is built from them, with one departure for safety: the "paused while moving" notice has no Resume button (decision 8: live data stays paused until the car stops). "Diagnostics — Fault codes — Desktop / Mobile" (phase 3) exist since 04/12/2026 and the Fault codes tab is built from them. Departures: the scan's progress shows in the step list and the codes appear in the Codes card as they're read (no separate "found so far" box); every code shows its reason line; a permanent code reads "Get it checked soon" (it's confirmed; the screen's sample said "Keep an eye on it"); the Permanent section explains that the car keeps these until its own checks pass; the possible causes say they're possibilities, not a diagnosis. "Diagnostics — History" and "— Scan details" (Desktop / Mobile, phase 4) exist since 04/12/2026 and the pages are built from them. Departures: saving is a card under the scan on the Fault codes tab ("Save to <vehicle>", then "View in history"), which Stitch didn't draw; the VIN check is a confirmation dialog only when the car couldn't be confirmed; notes are per scan, not per code. "Diagnostics — Overview" (the Vehicle health card), "Add Service Record — From fault code", "Vehicle Details — Diagnostics" and "Maintenance — Fault codes" (phases 5 and 6) exist since 04/12/2026 and are built from them. Departures: no "healthy" wording anywhere (the card reads the scan only); the supported sensor count falls back to the latest saved scan when no adapter is connected; a code with a repair logged shows its repair line instead of the urgency badge on the Maintenance card; record details gets a "Fault codes" card (not drawn); the vehicle card's buttons are hidden for archived vehicles.

## 9. Code descriptions (OBDex)

- **Source:** [OBDex](https://github.com/foerbsnavi/OBDex), data licence CC0 1.0, pinned to commit `9ba1ffa095f3140d9e21b985b322ddea3134bb60` (07/11/2026): 9,533 generic codes (P0, P2, P3, B0, C0, U0, U3), each reviewed with sources. Manufacturer-specific codes aren't in it.
- **What's bundled** (`dtc-library.ts`, generated): every code's English title, and the common causes (with how likely) for a reviewed list of 34 common generic codes: misfires, fuel trim, catalyst, EVAP, oxygen sensors, timing, crankshaft and camshaft sensors, EGR, idle, speed sensor, voltage, overheating, oil pressure, transmission, and the diesel rail pressure, turbo, glow plug and particulate filter codes. Causes are shown as possibilities ("Often", "Sometimes", "Rarely"), never as a diagnosis.
- **Another source** (a manufacturer's list, another language): it has to answer `DtcLibrary.describe(code)` in `dtc.ts` (`known` with a title and causes, or unknown with whether it's manufacturer-specific), stay loaded on demand by `loadDtcLibrary()` (a separate chunk, never fetched from the API) and carry its licence and version beside the data, like `OBDEX_COMMIT`. A code a source doesn't cover stays "Unknown", never guessed.
- **To update:** clone OBDex at the new commit, read `data/generic/*.yaml`, write `code` and `title.en` one per line into `DTC_TITLES` and `common_causes` (`likelihood`, `label.en`) of the listed codes into `DTC_CAUSES`, update `OBDEX_COMMIT` and this section, then spot-check well-known codes (P0420, P0300, P0171, U0100).
