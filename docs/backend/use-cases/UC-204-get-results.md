# UC-204 – Get Results

**Version:** 2.0  
**Status:** Implemented

## 1. Description

This use case allows the client to retrieve multiple test results, optionally filtered by a text search, athlete, test, date range, result type and training groups. The list is returned in parts.

It is intended to support displaying result history for individual athletes, reviewing results for a particular test, and retrieving results from a specific testing period.

## 2. Endpoint

`GET /api/results`

## 3. Request

All query parameters are optional.

| Parameter | Type | Required | Description |
|---|---|---|---|
| athleteId | Long | No | Filter by athlete ID |
| testId | Long | No | Filter by test ID |
| fromDate | LocalDate | No | Include results from this date onwards |
| toDate | LocalDate | No | Include results up to this date |
| type | TestResultType | No | TRAINING or COMPETITION |
| query | String | No | Words that must all occur in the athlete's or test's name |
| groupIds | Long, repeated | No | Current training groups of the athletes |
| oldestFirst | boolean | No | Reverse the dates; default `false` |
| offset | Integer | No | Number of groups to skip; default `0` |
| limit | Integer | No | Number of groups to return, 1–200; default `20` |

`offset` and `limit` count **groups of one date and test**, not single results, so a group is never cut in half.

Date parameters must use ISO format `YYYY-MM-DD`.

## 4. Validation rules

1. If provided, `athleteId` must be a positive integer.
2. If provided, `testId` must be a positive integer.
3. If provided, `fromDate` and `toDate` must be valid ISO dates.
4. If both dates are provided, `fromDate` must not be later than `toDate`.
5. If provided, `type` must be either `TRAINING` or `COMPETITION`.
6. `offset` must not be negative and `limit` must be from 1 to 200.
7. Invalid query parameters must result in `400 Bad Request`.

## 5. Filtering rules

1. All provided criteria must be combined using AND logic.
2. `athleteId` filters results belonging to the specified athlete.
3. `testId` filters results associated with the specified test.
4. `fromDate` is inclusive.
5. `toDate` is inclusive.
6. `type` filters by result type.
7. If no filters are provided, all results match.
8. An unknown but valid `athleteId` or `testId` must return an empty page, not `404 Not Found`.
9. `query` ignores the case, also of Polish letters.
10. Administrators can read all results, coaches those of athletes in their groups. Requesting another group is rejected with `403 Forbidden`, as is the whole list for athlete accounts.
11. Results must be returned regardless of whether their associated athlete or test is active or inactive.

## 6. Response

Response: `ResultPageResponse` with `results` and `total`, the number of all results that match the filters, including those not returned.

Each item of `results` uses the response structure defined in UC-203:

- id
- athleteId
- testId
- resultDate
- value
- type
- testName
- unit

If no results match the criteria, `results` is empty.

## 7. Sorting

Results must be sorted deterministically:

1. `resultDate`, newest first, or oldest first with `oldestFirst=true`.
2. Test name in Polish order, with numbers compared by value ("60 m" before "100 m").
3. The best result first, according to `higherIsBetter` of the test.
4. Athlete name, then `id` descending.

## 8. HTTP responses

- `200 OK` – query executed successfully, including when no results match.
- `400 Bad Request` – invalid query parameter or invalid date range.

## 9. Transaction handling

Use a read-only service-layer transaction.

## 10. Out of scope

- Client-controlled sorting other than reversing the dates.
- Full athlete or test objects in the response.
- Aggregations, statistics, or rankings.
- Exporting results to CSV or Excel.

## 11. Dependencies

- UC-201 – Add Result
- UC-202 – Add Multiple Results
- UC-203 – Get Result

No database schema migration is required.

## 12. Tests with results

`GET /api/results/tests` returns the tests that have at least one result visible to the user, as `TestResponse`, including inactive tests. The results list uses it for its test filter, because coaches do not receive inactive tests elsewhere.
