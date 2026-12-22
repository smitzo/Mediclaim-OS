# API

The backend serves an interactive reference at `/docs` in development. Every path below starts with `/api`.

## Sign in

Sessions use an HttpOnly cookie, and every write needs a CSRF token.

1. `GET /auth/csrf`. Keep the cookie and the returned `csrf_token`.
2. Send that token as `X-CSRF-Token` with `POST /auth/sign-in` or `POST /auth/register-company`.
3. Use the **new** `csrf_token` from the response for later writes.
4. `POST /auth/sign-out` ends the session.

Sessions are stored hashed, expire, and can be revoked. Passwords use PBKDF2-SHA256 with 600,000 iterations. Too many attempts return `429`; successful sign-ins do not use the allowance.

## Roles

| Role | Can do |
|---|---|
| `uploader` | Read, upload, retry |
| `reviewer` | Read, save reviews |
| `administrator` | All of the above, delete claims, add members |
| Demo | Nothing stored here: every write returns `403` and its claim lists are empty |

Registering a company creates its first administrator. Roles are read from the database on every request, and no role can see another company. The fictional claims shown to the demo, and any review of them, stay in the browser.

## Endpoints

| Method and path | Role | Purpose |
|---|---|---|
| `GET /me` | any | Current session |
| `POST /auth/users` | administrator | Add a member with `username`, `password` and `role` |
| `GET /limits` | public | Upload limits |
| `POST /claims` | uploader | Queue one PDF |
| `POST /claims/batch` | uploader | Queue several PDFs; some can succeed while others fail |
| `POST /process` | uploader | Process one PDF and wait for the result |
| `GET /claims` | any | List claims, newest first; `X-Total-Count` holds the number that match |
| `GET /claims/summary` | any | Number of claims in each state |
| `GET /claims/overview` | any | Dashboard data: claims received per day for 14 days, review reasons and the five oldest claims waiting; `timezone` sets the day boundary |
| `GET /claims/{job_id}` | any | One claim |
| `GET /claims/{job_id}/document` | any | The PDF |
| `GET /claims/{job_id}/result` | any | Extracted values, evidence and findings |
| `GET /claims/{job_id}/review` | any | Latest review |
| `PUT /claims/{job_id}/review` | reviewer | Save a review |
| `POST /claims/{job_id}/retry` | uploader | Process a failed or incomplete claim again |
| `DELETE /claims/{job_id}` | administrator | Delete the claim and its PDF |

`GET /claims` accepts `limit`, `offset`, `q` and a repeatable `state`: `queued`, `processing`, `needs_review`, `succeeded`, `partial` or `failed`.

Uploads accept an `Idempotency-Key` header. Repeating a request with the same key returns the original job; the same key with different content returns `409`.

## Results

- Money is a decimal string with two places, rounded half up. Totals may differ by up to 0.01.
- Each billing document is reconciled on its own. The primary hospital bill also appears as `itemized_bill`.
- A currency that is not printed on the document stays `null`.
- A job can be `succeeded` while its extraction says `needs_review`. The reasons are in `validation_findings`.
- Evidence is an exact text span, a page-only match for prose, or marked missing or derived.

[How a claim becomes a reviewed result](understanding.md) explains these with an example.

## Reviews

A review is `approved`, `rejected`, `corrected` or `needs_review`. The first three clear the claim's review flag and set `review_decision` on the job; `needs_review` reopens it.

Send `expected_version` and `result_version` with each review. If someone else saved first, the response is `409` and nothing is overwritten. Corrections are stored beside the original result; send only the fields that changed, and a list whole. When `itemized_bill.line_items` changes, `charge_sources` can give, for each corrected charge, the zero-based position of the extracted charge it came from, or `null` for one a person added. It keeps each charge linked to its own place in the PDF. Approval needs every blocking finding resolved, and the others acknowledged with a note.
