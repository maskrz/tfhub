# Testing Sessions with Contact Mat

**Status:** Implemented. The owner accepted the
[mat checklist](../testing-session-mat-checklist.md) on 31.12.2026.

This document records the agreed testing-session workflow and the technical
implementation limitations. Testing sessions
are distinct from training sessions and from login sessions.

## 1. Purpose and scope

A coach conducts a group testing session using an external ESP32 contact mat.
Each testing session has exactly one protocol: **CMJ**, **Drop Jump**, or
**Repeated Jumps (Pogo)**. A coach who wants to use multiple protocols creates
separate sessions. **Nowa sesja z tymi zawodnikami** on an ended session copies
its people to a new one; the mat stays connected.

The mat measures independently and communicates directly with the Angular
browser application using Web Bluetooth. Angular submits measurements to the
TFHub backend through the existing REST architecture. The backend validates and
persists session data and results; it does not communicate with the ESP32.
The existing BLE protocol and standalone browser client in the separate Contact
Mat repository are the source of truth for device communication. Do not invent
or replace the protocol or redesign its measurement algorithms.

## 2. Session workflow

The session list is searched by test, protocol, coach or group, filtered by date
and status and sorted on the server, and is loaded in parts of 25. Sessions can be opened from the list;
the mobile layout presents the same information as cards. Its creator
can permanently delete a session after confirmation, including
its participants, attempts and currently linked test results. Deletion is
allowed in every status, including when an attempt is unresolved; it does not
stop the mat or clear its pending result. The dialog warns about this for
active sessions. Previously deleted or unlinked results cannot be deleted
again. Linked results of athletes the creator no longer trains are not deleted:
they stay in the athlete's history as ordinary results. If the deletion fails,
the entire operation rolls back.

The coach creates a session, selects one test and a list of participants:
registered athletes and/or people entered by name. A session can contain only
guests. The creation and add-athlete selectors are searchable;
participants can also be added during a draft or active session. Guest names
are required, at most 201 characters, and stored as session-specific names,
not athlete records. Two guests may have the same name and remain distinct
participants. There is no planned number of attempts: the coach decides when
someone is done. The test's Contact Mat code determines the protocol. The coach
starts the session at once or saves it for later. Starting a session must not
arm the mat or start a measurement.

During the active session, the coach explicitly prepares every measurement
with the **Gotowy do próby** button. TFHub waits for a device status confirming
that the test is armed; a successful Bluetooth write alone is not confirmation.
The screen shows the athlete, protocol, progress and an instruction. Once the
device reports a retained result, TFHub automatically retrieves and saves it,
then acknowledges it to the device. The coach does not operate GET or ACK.
The coach can add athletes and switch between them at any time in the queue.
The same athlete stays selected after each attempt. **Następny zawodnik** marks
them `FINISHED` and selects the next `PENDING` person; without an accepted attempt
the button is **Pomiń zawodnika** and marks them `SKIPPED`. The queue menu reorders,
skips, restores or removes people. Only someone without attempts, apart from
cancelled ones, can be removed, and a session keeps at least one participant.
The existing device supports only one unresolved measurement at a time; it
must be decided and reconciled before another is started. The interface displays
accepted attempt counts without a target; the existing target field remains in
stored sessions for API compatibility.

The active view shows the test and date, mat connection status, the current
athlete with their attempts and best result, and the queue. Before ending, a
dialog lists the results to be saved, who has no accepted attempt and who is not
marked as finished. After the end, a summary shows athletes and their results,
including incomplete testing. An ended session cannot be reopened; results are
corrected in **Wyniki**.

## 3. Attempts and measurements

Each physical measurement is an attempt. For Pogo, one attempt is one complete
series of **10 jumps**.

After receiving a measurement, the coach makes one of two decisions:

- **ACCEPT:** the measurement is valid and counts as an accepted attempt.
- **DISCARD:** the measurement is invalid or unsuitable. It remains in session
  history but does not count as accepted or contribute to the final result
  or session statistics.

A decision can be changed until the session ends; an invalid measurement can
never be accepted. There is no separate repeat decision or state. After discarding, the coach
explicitly decides whether to perform another attempt or finish the athlete.
Progress counts accepted attempts, not physical measurement events.

Valid simulated measurements may also be accepted when they meet the same
protocol completeness and positive-value requirements as real measurements.
Their `simulated` flag remains in the raw attempt history. Accepted simulated
measurements contribute to final results and ordinary result statistics; the
existing `TestResult` does not itself identify a result as simulated. The session
labels them **Symulacja**, both on the mat's status and on each attempt.

The testing-session domain retains the complete measurement for every attempt,
including discarded attempts. Depending on the protocol, this includes flight
time, contact time, jump height, RSI, Pogo per-jump data, series statistics and
any other metrics actually supplied by the mat. The original JSON is stored
as text without rounding.

## 4. Final results

Final results are calculated when the coach chooses **End session**. Only
accepted attempts contribute:

| Protocol | Final value for an athlete |
|---|---|
| CMJ | Maximum `jump_height_m`, in `m` |
| Drop Jump | Maximum `rsi`, in `m/s` |
| Pogo | Minimum `average_contact_time_ms` across accepted 10-jump series, converted to `s` |

Create one existing `TestResult` for each registered athlete with at least one accepted
attempt. Guests' accepted attempts and calculated final values are retained in
the session, but no `TestResult` or athlete record is created for them.
If the coach no longer trains a registered athlete, or the athlete is inactive,
when the session ends, no `TestResult` is created for them. The session still
ends, keeps their final value and stores the reason (`NOT_TRAINED` or
`INACTIVE`), which the summary shows. The result is not added later.
Do not create a result for a participant with no accepted attempts. Do
not create a `TestResult` for each physical attempt or introduce a separate
manual publication action or publication state.

An administrator assigns optional, unique Contact Mat codes `CMJ`, `DJ`, or
`POGO` to existing `AthleticTest` definitions; no mapping is inferred from a
name or migrated automatically. Codes require units `m`, `m/s`, and `s`
respectively. New sessions validate the selected definition's code against
their protocol. Existing sessions retain their stored test and protocol. The
backend must derive or verify the final value against persisted accepted
measurements, using the existing measurement definitions once inspected. The
current calculation rounds the selected value explicitly to three decimal
places using `HALF_UP` after unit conversion; it rejects values that round to
zero or do not fit `NUMERIC(12,3)`. Original measurement JSON retains its full
device precision.

The full measurement history remains in the testing-session domain. The session
summary must preserve the original selected measurement independently of later
edits or deletion of the `TestResult`. When showing a current linked result,
apply existing result authorization. If a previously created result was
deleted, indicate that without deleting the measurement history or
automatically recreating it. If the current result is not accessible under
existing rules, do not reveal its details.

Existing result editing, deletion, authorization and statistics behavior remain
unchanged. See [UC-201](use-cases/UC-201-add-result.md),
[UC-205](use-cases/UC-205-update-result.md) and
[UC-206](use-cases/UC-206-delete-result.md).

## 5. Ownership and authorization

- A session has an owner and one or more training groups. Only a `COACH` may
  create one, for groups they train; the creator becomes the owner.
- The owner and every coach who currently trains **all** of its groups can open and
  run it (`canManage`), while holding the `COACH` role. Other coaches cannot access it.
- Only the owner can delete it (`canDelete`), because that also deletes results.
- All `ADMIN` users can view it. They cannot run it, but can hand it over to another
  active coach, for example when the owner has left.
- Registered athletes must belong to one of the session's groups when they are added,
  so a coach never sees an athlete of someone else's group.
- Sessions created before groups were added have none. Only the owner runs them, and
  athletes of any group the owner trains can be added.
- A training group used by a session cannot be deleted.
- Later athlete training-group changes do not revoke the owner's or an
  administrator's access to the session and its retained history.
- Do not change ordinary `TestResult` authorization or add a privileged bypass
  for session results.

The existing `ResultService.createResult` checks the acting user's current
athlete access. Consequently, a session owner may retain access to a session
while no longer being allowed to create a result for one of its participants.
Ending the session then skips that result, as described in section 4.

## 6. Implementation

The intended implementation is a dedicated testing-sessions backend module
within the modular monolith, not a separate system or a reuse of the training
session entity. Its domain should distinguish the session, ordered athlete
participation and individual attempts while reusing existing athlete, test and
result models. Cross-module operations must go through the owning module's
service layer.

Persist session and attempt state so a browser refresh can restore the
workflow. BLE connection state is browser-local. Surface disconnections and
measurements that have not yet been saved; recovery of unsaved measurements
depends on the existing mat protocol. Protect retries and duplicate
submissions, including repeated End-session requests, against duplicate results.
Create a persistent attempt before starting a measurement. Retrieve the full
device result and durably persist it against that attempt before sending
`ACK <id>`; ACK confirms capture, not trainer acceptance. Never ACK after a
failed backend save. The device retains only one result in RAM and cannot
guarantee recovery after reset or power loss.

The implementation calculates final values, creates results through the result
service and completes the session in one
transaction. If saving fails, report the error and keep the session active;
retain previously saved attempts. The test must be active when the session is
created and started; deactivating it later does not block ending the session.

The Angular feature should follow existing feature-oriented organization,
responsive UI and API-service conventions. Its navigation must distinguish
testing sessions from the existing login-session management view. No new
infrastructure, backend-to-mat communication, polling or mobile application
is required by this design.

Migration `V22__create_testing_sessions.sql` introduces sessions, ordered
participations and attempts. A session selects an existing active test with
the required unit; attempts retain the raw payload and accepted attempts alone
are used for final results. An unresolved attempt blocks session completion.
Only active, currently accessible athletes can be added.
Migration `V23__add_contact_mat_test_code.sql` adds the nullable unique code
and leaves existing definitions unassigned. Administrators assign codes in
test management. The date may be edited by the session owner
while a session is draft or active. New sessions and completion results use
`TRAINING`; completion also uses `TRAINING` for older active sessions.
Migration `V24__allow_guest_testing_participants.sql` makes the participant
athlete reference nullable and prevents a guest from linking to a `TestResult`.
Existing registered participants and results are unchanged.
Migration `V26__add_testing_result_omitted_reason.sql` adds the optional reason why
a registered participant's final value has no `TestResult`. The API returns it as
`resultOmittedReason`.

Migration `V30__share_testing_sessions_by_group.sql` adds the groups of a session.

The authenticated staff API is rooted at `/api/testing-sessions`. It provides
`GET` and `POST` on the collection, `GET /running`, `GET /{id}`, `DELETE /{id}`,
`POST /{id}/start`, `POST /{id}/participants`,
`PATCH /{id}/date`, `PUT /{id}/owner` (administrators, `{userId}`),
`PUT /{id}/participants/order`, `PATCH` and `DELETE /{id}/participants/{participantId}`,
`POST /{id}/participants/{participantId}/attempts`,
`PUT /{id}/attempts/{attemptId}/measurement`,
`POST /{id}/attempts/{attemptId}/acknowledge`,
`POST /{id}/attempts/{attemptId}/decision`,
`POST /{id}/attempts/{attemptId}/abandon`, and `POST /{id}/end`.
`GET` on the collection returns `{ items, total }` and accepts `query` (every word
must match), `status`, `fromDate`, `toDate`, `sort` (`DATE` by default, `TEST` or
`PARTICIPANTS`), `ascending`, `offset` and `limit` (25 by default, at most 200).
Both lists return only a summary with the number of participants; participants and
attempts are returned for a single session. `GET /running` returns the active
sessions the current coach can continue.
Measurement submission carries `rawJson` of at most 16384 characters, checked before it is
logged; `attemptTarget` is at most 100. Decisions are `ACCEPT` or `DISCARD`.
An attempt intent uses a client-generated UUID and the browser's device ID.
Session creation requires `groupIds` and accepts `athleteIds` and optional `guestNames` arrays, with at
least one participant across both. Adding a participant accepts exactly one of
`athleteId` or `guestName`. In responses, a guest has `athleteId: null`; their
`athleteName`, attempts and final value remain available in session history.

The frontend creates the intent before START and saves the complete payload
before ACK. Trainer decisions can be recorded independently of ACK; another
capture and session completion remain blocked until the saved attempt is
decided and its device state is reconciled. The session list and workspace use
separate URLs. Reloading a workspace retrieves that session and its attempts
from the server; opening the list does not automatically reopen a previously
viewed session.

On reconnect, for a saved but unconfirmed attempt, the browser checks the same
device's STATUS. It retries ACK only if the pending ID matches the saved result.
If the device is idle with no pending result, it records reconciliation without
claiming to know whether ACK or a device reset cleared it. A different pending
result or active measurement blocks reconciliation. The acknowledgement endpoint
records the browser's observation, not independent proof of device receipt.
The device retains only one result in RAM; reset or power loss can destroy it
before capture. The existing firmware reports VALID, INVALID and CANCELLED
results through the same retained JSON mechanism. Invalid and cancelled results
remain in history and cannot be accepted.

Each complete UTF-8 result is logged in the browser console immediately after
chunk reassembly, before JSON validation or saving. The backend logs each
authorized session submission at INFO before measurement validation and
persistence, including retries and failed saves. The backend payload is encoded
as a JSON string so embedded line breaks cannot create fake log entries. These
logs can contain measurement data linked to an athlete; protect access and
retention according to [security requirements](../security.md). A result that
cannot be fully retrieved or decoded is not available as a complete payload.

While the mat measures, **Anuluj pomiar** sends `CANCEL`. The firmware then holds a
`CANCELLED` result, which is saved and acknowledged like any other and discarded
automatically, because nothing was measured.

The firmware keeps measuring and keeps its result when Bluetooth disconnects. The
browser remembers the mat until the page is reloaded: **Połącz ponownie** connects it
without the browser's list, and **Wybierz matę z listy** chooses another one. The
screen stays on while an active session has a connected mat, if the browser allows it.

The coach can also close an open attempt without the mat, after a confirmation:

- **Anuluj próbę** abandons an attempt that has no saved measurement.
- **Zamknij pomiar bez maty** records the acknowledgement of a saved measurement
  that the mat did not confirm. The measurement and its decision are kept.

Both are offered only when the mat cannot finish the attempt: it is disconnected,
it is a different mat, retrieving the result failed, or it is idle without the
result. The old measurement can remain on the mat, so the coach is told to turn it
off and on again. The view repeats this when a connected mat is measuring or holds
a result while no attempt is open.

Recovery scenarios:

| Interruption | Recovery |
|---|---|
| Saved before ACK, or reloaded while the matching result remains pending | The existing attempt is restored and ACK is retried for that ID. |
| ACK processed but confirmation lost | An idle device without a pending result is reconciled; the saved measurement is not treated as missing. |
| Reload after recorded acknowledgement | The session, measurement, acknowledgement and any decision are reloaded from the server. |
| Repeated submission after reconnect | The same attempt and identical raw payload are idempotent; another attempt cannot claim the same device/result ID. |

If an attempt has no saved payload yet, the matching device's pending result
must still be retrieved and successfully persisted before ACK. If no result
is pending, the operator can cancel the attempt; the client cannot infer that an
unsaved result survived a reset.

## 7. Remaining limitations

- A device reset cannot be distinguished from an ACK already processed;
  either way, an already persisted measurement remains available.
- Abandoning an unreceived capture relies on the operator checking the same
  device is idle and has no pending result; the backend cannot verify BLE
  state. Never abandon a capture while its measurement could still complete.
- The browser must support Web Bluetooth and use a secure context. Device
  notifications drive normal result retrieval; the device status is not polled.
  If retrieval or saving fails, the coach can retry without acknowledging an
  unsaved result. The red/green LED behavior depends on the device firmware.
