# TFHub Security Architecture

**Status:** Implementation in progress; this document defines the agreed security contract
**Scope:** Browser application with administrator, coach, and athlete accounts

## 1. Purpose

This document defines the security architecture for TFHub's planned public-facing web application. It describes the intended protection for the Angular frontend, Spring Boot REST API, and PostgreSQL database.

The requirements below are architectural direction, not a statement that the mechanisms are already implemented. Authentication is part of the initial public-facing application scope; implementation must follow this document and the backend architecture.

## 2. Security Principles

- Business functionality must not be publicly accessible.
- Enforce authentication and authorization in the backend; frontend controls are not a security boundary.
- Prefer simple, well-supported Spring Security and browser mechanisms over additional infrastructure.
- Use secure defaults and minimize externally reachable services and stored secrets.
- Do not expose credentials, tokens, personal data, stack traces, or internal configuration unnecessarily.
- Keep unresolved implementation choices explicit and decide them before the relevant mechanism is implemented.

## 3. Authentication and Account Scope

Use Spring Security for backend-enforced authentication. Accounts are persisted in the PostgreSQL `users` table with a unique username, Argon2id password hash, first and last name, active status, account creation time, and password-change time. An account holds one or more roles (`ADMIN`, `COACH`, `ATHLETE`) in `user_roles`. Password hashes are never plaintext and must not be stored in configuration or environment variables.

The application has no public registration or email-based password recovery. Administrators manage accounts through the ADMIN-only `/api/accounts` API; it validates roles and assignments and uses the existing relationship tables. `PasswordHashGenerator` remains available for local provisioning. Never commit production credentials or seed a default password.

`User` is an application login account, not an `Athlete`. An athlete account is linked through `user_athlete_access`; exactly one athlete must be linked to an `ATHLETE` account for this release. The relationship remains many-to-many for future flexibility. Coaches are linked to multiple training groups through `user_training_group`; this membership grants access. Every group has exactly one main trainer, chosen from its coaches, with no additional permissions. Athletes optionally belong to one current training group; group reassignment changes current access but does not alter historical results.

## 4. Session Management

Use Spring Security server-side sessions rather than JWT. A browser-managed session cookie and backend session state are sufficient; logout invalidates the session without client-side token storage.

The session lifecycle must:

- Create an authenticated session after successful login.
- Rotate the session identifier on authentication to mitigate session fixation.
- Expire the session after 14 days of inactivity. Authenticated activity renews this rolling idle timeout.
- Issue a persistent session cookie on login and renew its 14-day lifetime with authenticated activity so it survives browser closure, subject to browser privacy settings.
- Do not impose a shorter absolute maximum lifetime; an active session may remain authenticated beyond 14 days.
- Invalidate the server-side session on logout and expire or clear the corresponding browser cookie.
- Allow each authenticated user to list and revoke any individual session belonging to their own account.
- Apply revocation immediately so the revoked session cannot make another authenticated request.
- Reject requests using missing, invalid, expired, or logged-out sessions.
- Reject and invalidate sessions for inactive users. Check current account activity on authenticated requests so direct database deactivation takes effect on the next request.
- Reject sessions whose roles no longer match the account's current roles.

Use in-memory sessions and an in-memory user-to-session registry for the initial single-instance deployment. Never return the servlet session identifier in API responses; session-management endpoints use a separate opaque handle that is not an authentication credential. A backend restart may invalidate active sessions and clears the registry. This design does not support multiple backend instances.

## 5. Session Cookie Security

The session cookie must:

- Be `HttpOnly`.
- Be `Secure` in production.
- Use `SameSite=Lax`.
- Have a persistent maximum age matching the 14-day server idle timeout, renewed on authenticated requests.
- In production, use a `__Host-` prefixed name, `Path=/`, and no `Domain` attribute, if supported by the framework.

Never store session identifiers or credentials in browser `localStorage` or `sessionStorage`.

## 6. CSRF Protection

Keep Spring Security CSRF protection enabled for browser-authenticated requests and protect all state-changing requests.

Use Angular HttpClient's built-in XSRF support with an `XSRF-TOKEN` cookie and `X-XSRF-TOKEN` request header. The CSRF cookie must be readable by Angular; it is not the HttpOnly session cookie or an authentication credential. Both the CSRF cookie and session cookie use `SameSite=Lax`; set `SESSION_COOKIE_SECURE=true` in production and set `SESSION_COOKIE_NAME=__Host-TFHUBSESSION` to use the production host-prefixed cookie. The host prefix requires HTTPS, `Path=/`, and no `Domain` attribute.

The authentication API contract is:

| Method | Endpoint | Access | Behavior |
|---|---|---|---|
| `GET` | `/api/csrf` | Public | Initialize or refresh the CSRF token; return `200 OK` and set the `XSRF-TOKEN` cookie. |
| `POST` | `/api/auth/login` | Public, CSRF required | Accept `username` and `password`; establish a session on success. |
| `GET` | `/api/auth/session` | Authentication required | Return authenticated user identity and roles, or `401 Unauthorized`; never return password data. |
| `GET` | `/api/auth/sessions` | Authentication required | List the authenticated user's active sessions with an opaque handle, creation time, last activity time, and current-session indicator. |
| `DELETE` | `/api/auth/sessions/{sessionHandle}` | Authentication required, CSRF required | Revoke one of the authenticated user's sessions; return `204 No Content` or `404 Not Found` for an unknown or non-owned handle. |
| `POST` | `/api/auth/change-password` | Authentication required, CSRF required | Change the authenticated user's password after verifying the current password; end all sessions of the account. |
| `POST` | `/api/auth/logout` | Authentication required, CSRF required | Invalidate the current session; return `204 No Content`. |
| `GET` | `/api/accounts` | ADMIN, authentication required | List accounts with optional username, role, and active-status filters. |
| `POST` | `/api/accounts` | ADMIN, authentication and CSRF required | Create an active account with role-specific assignments. |
| `PUT` | `/api/accounts/{id}` | ADMIN, authentication and CSRF required | Update username, name, roles, and role-specific assignments. |
| `PATCH` | `/api/accounts/{id}/status` | ADMIN, authentication and CSRF required | Activate or deactivate an account. |
| `POST` | `/api/accounts/{id}/password` | ADMIN, authentication and CSRF required | Reset an account password using Argon2id; end all sessions of the account. |

Password changes use the existing Argon2id encoder and update `users.password_changed_at` transactionally. Both a self-service change and an administrator reset end every session of the account, including the current one. The active-session filter also rejects a session opened with a password that is no longer current. Deactivation and role changes are detected by the active-session filter on the next request. The session registry supports users revoking their own sessions; it does not add an administrator operation for revoking another account's sessions.

Login request body:

```json
{
  "username": "coach",
  "password": "provided-by-user"
}
```

Successful login returns `200 OK` with authenticated state and the safe user identity and roles. Invalid credentials return `401 Unauthorized` using a generic standard API error response. The session check returns the same safe identity and roles shape or `401 Unauthorized`. Logout returns no response body. After successful login and logout, the frontend calls `GET /api/csrf` to refresh the CSRF token. Never expose password hashes or other credential data through the API.

Verify token initialization, refresh, and state-changing request validation with a simple end-to-end test.

## 7. API Access Control

- Require authentication for all business endpoints.
- Require the ADMIN role for every `/api/accounts/**` endpoint.
- Require the ADMIN role for training-group management; the accessible-groups and assigned-groups endpoints are scoped to the current user.
- Return HTTP `401 Unauthorized` for unauthenticated API requests; do not redirect API clients to an HTML login page.
- Return HTTP `403 Forbidden` when an authenticated request is not permitted, including when CSRF validation fails.
- Allow only `POST /api/auth/login` and `GET /api/csrf` without authentication. `GET /api/auth/session` returns `401 Unauthorized` when no authenticated session exists.
- Require `ADMIN` to manage tests. Coaches may read active tests needed to enter results; they cannot create, update, activate, deactivate, or delete tests. Athlete accounts cannot manage or browse tests as a global resource.
- Permissions of an account with several roles add up. See the table below.
- Administrators can read all business data but cannot change trainings, imports, test results or testing sessions. They manage all athlete records, PZLA identifiers and competition results. Coaches can access only athletes currently assigned to their groups and results belonging to those athletes; unassigned athletes are not coach-accessible. Athlete accounts can read only their linked athlete profile, history, and statistics and cannot mutate athletes or results. An athlete who is also a coach can change their own results only when training their own group.
- Scope must be enforced in service and data-access paths for lists, direct IDs, updates, deletes, profile history, batches, records, and dashboard aggregation. Route guards and filters in Angular are UX only.
- An athlete created by a coach must be assigned to one of that coach's groups in the create request. The server validates current membership. An administrator may create an unassigned athlete or choose any group. Administrators can manage groups; group deletion is rejected while any records reference the group.
- New results require active tests. An existing result may be edited with its current inactive test retained; it cannot be changed to another inactive test.
- Return `404` for inaccessible scoped resources where revealing their existence would leak data. Use `403` for authenticated users denied an operation independent of hidden-resource existence.
- Do not expose Actuator or a health endpoint publicly. Reconsider a minimal health endpoint only if a concrete deployment requirement appears.

| Area | ADMIN | COACH (own groups) | ATHLETE (own data) |
|---|---|---|---|
| Accounts, groups, test definitions, PZLA events, backups | Manage | Read tests and PZLA events | – |
| Athlete records, PZLA IDs, synchronization, competition results | Manage all | Manage | Read |
| Trainings and training imports | Read, print, export all | Manage, including individual trainings with at least one own athlete | Read visible FREE_TEXT |
| Test results | Read all | Manage | Read |
| Testing sessions | Read all; change the owner | Run sessions whose groups they all train, and own sessions; delete own sessions | – |

Athletes without a group are managed only by administrators, and nobody can add training data for them until they are assigned to a group. Responses contain `canManage` or `canTrain` flags for the UI; they do not replace server-side checks.

The backend must enforce these rules regardless of Angular route or component visibility.

## 8. Password Storage

- Use Spring Security's `PasswordEncoder` with Argon2id.
- Start with OWASP's recommended minimum Argon2id parameters: 19 MiB memory, 2 iterations, and parallelism 1. Benchmark on the Raspberry Pi before deployment.
- Add BouncyCastle only if required by the selected Spring Security implementation.
- Store the encoded password hash in PostgreSQL's `users.password_hash` column; never store plaintext passwords or reversible password encryption.
- Administrators create accounts and reset passwords through the account API; every user can change their own password. There is no public registration or password-recovery endpoint. The first administrator is created with a local procedure.
- Do not log passwords or include them in API responses.
- Do not implement custom cryptography.

## 9. Login Abuse Protection

Apply simple server-side, in-memory rate limiting to login: within 15 minutes, allow no more than 5 failed attempts for one account from one source IP, and no more than 20 from one source IP for all accounts together. Reaching a limit starts a 15-minute cooldown. A successful login clears only the counter of that account at that address. Do not permanently lock the account.

The limits need the real client address. Nginx takes it from Cloudflare, and only from the tunnel; see "Real visitor address" in [`docs/deployment/architecture.md`](deployment/architecture.md). Without this, all users would share the address limit.

Use generic login error messages and do not rely on Angular controls or client-side throttling. Log relevant authentication failures without logging submitted credentials or secrets.

## 10. Angular Security Responsibilities

- Do not store credentials, session identifiers, or authentication tokens in `localStorage` or `sessionStorage`.
- Use browser-managed session cookies; frontend JavaScript must not attempt to manage the session identifier.
- Use Angular HttpClient's built-in XSRF support with the `XSRF-TOKEN` cookie, `X-XSRF-TOKEN` header, and backend CSRF initialization endpoint.
- Handle `401` responses by presenting the unauthenticated state and directing the user to the login flow as appropriate.
- Handle `403` responses as access or request-forbidden errors; do not treat them as proof that the user is unauthenticated.
- Route guards may improve navigation and user experience, but they are not access control. The backend must protect every business endpoint.
- Display role-appropriate navigation and actions. Coaches select from their assigned groups for the dashboard; no selection means all their groups. Athletes use an own-profile/statistics view and do not have the global Results view.
- Never include secrets in frontend source, build-time public configuration, or production bundles.

## 11. Same-Origin Deployment and CORS

The preferred production arrangement is for Nginx to serve the Angular production build and reverse-proxy `/api` requests to Spring Boot under the same public origin. This keeps browser requests same-origin and avoids unnecessary CORS configuration.

Do not enable permissive CORS as a substitute for authentication, CSRF protection, or correct reverse-proxy routing. If a separate origin is later required, explicitly define and restrict allowed origins, credentials, methods, and headers before enabling cross-origin requests.

## 12. Transport Security and Cloudflare Tunnel

- Public access must use HTTPS.
- Nginx serves the frontend and reverse-proxies `/api` to the Spring Boot API, in line with the target deployment architecture.
- Cloudflare Tunnel provides public connectivity without requiring a public IP address or inbound router port forwarding. It does not replace application authentication or authorization.
- Trust forwarded headers only from the known Nginx proxy on the private Docker network. Configure Nginx to overwrite incoming forwarding headers rather than passing untrusted client values through.
- Ensure there is no unintended public route directly to the origin, Spring Boot, PostgreSQL, or other internal services. Expose only the intended ingress path.
- The origin and tunnel configuration must preserve secure scheme and host information needed by the application without trusting arbitrary proxy sources.

Nginx sends a content security policy, `X-Frame-Options`, `X-Content-Type-Options` and `Referrer-Policy` with the frontend. Scripts may come only from the application's own files, so do not add inline scripts; critical-CSS inlining is turned off in `angular.json` for this reason. Spring Security sets its own headers for `/api`. HSTS is not sent: browsers already allow only HTTPS for the top-level domain in use (`.app`). Add it if the application moves to another domain.

Keep the proxy configuration simple and verify it during deployment.

## 13. Secrets and Configuration

- Never commit real passwords, tokens, private keys, or other secrets to Git.
- Supply secrets at runtime using root-restricted secret files or an equivalent protected Compose mechanism.
- Runtime secrets include database passwords, account provisioning secrets, and Cloudflare Tunnel tokens.
- Use separate credentials and secret values for development and production.
- Do not embed secrets in Angular bundles, Docker images, source code, example configuration, or logs.
- Example configuration may contain placeholders only.
- Restrict access to production configuration and rotate credentials if they are exposed.

## 14. Database and Infrastructure Security

- Keep PostgreSQL on a private Docker network; do not expose its port publicly.
- Use dedicated database credentials for the application with only the permissions it needs.
- Do not use database superuser credentials for routine application access.
- Store daily encrypted PostgreSQL backups outside the Raspberry Pi. Retain 30 daily and 12 monthly backups, and perform a restore test quarterly.
- Review operating system, Docker image, and application dependency updates monthly; apply critical security fixes promptly.
- Do not expose Actuator endpoints publicly.
- Keep development and production environments, data, and credentials separate.

## 15. Logging and Error Handling

- Log relevant authentication and authorization events, including successful authentication, failed authentication, logout, and denied access, at an appropriate level.
- Never log passwords, session identifiers, CSRF tokens, Cloudflare Tunnel tokens, or other secrets.
- Avoid unnecessary athlete personal data in application and access logs.
- Do not return stack traces, internal configuration, SQL details, or other implementation details in API errors.
- Return consistent client-safe error responses while retaining appropriate diagnostic detail only in protected server-side logs.
- Retain logs for approximately 30 days and restrict access to operationally authorized users.

## 16. Security Verification Checklist

- [ ] All business endpoints reject unauthenticated requests with HTTP `401`, without an HTML redirect.
- [ ] Only `POST /api/auth/login` and `GET /api/csrf` are accessible without authentication; the session check returns 401 when unauthenticated.
- [ ] Authenticated sessions rotate their identifier after login, expire after 14 days without activity, remain valid beyond 14 days when active, and are invalidated at logout.
- [ ] Users can list and revoke their own sessions; API responses never expose servlet session identifiers, and one user cannot revoke another user's session.
- [ ] Production session cookies are `HttpOnly`, `Secure`, and use the approved `SameSite` policy.
- [ ] No credential or session identifier is stored in browser web storage.
- [ ] CSRF protection remains enabled and state-changing browser requests are validated.
- [ ] Users are provisioned locally; only Argon2id password hashes are stored in PostgreSQL, and credentials are never exposed through the API.
- [ ] ADMIN, COACH, and ATHLETE permissions are enforced server-side for every business endpoint.
- [ ] Coach data access is restricted to current group membership, including direct IDs, result writes/deletes, batches, profile history, dashboard counts, recent results, and records.
- [ ] ATHLETE accounts can read only their associated athlete and cannot mutate athlete or result data.
- [ ] Coaches must select one of their assigned groups when creating an athlete; administrators may create an unassigned athlete.
- [ ] New results require active tests; edits may retain the existing inactive test but cannot switch to another inactive test.
- [ ] Login attempt throttling is enforced server-side.
- [ ] Angular route guards are not relied upon to secure API data or operations.
- [ ] PostgreSQL and internal application services are not publicly reachable.
- [ ] Forwarded headers are trusted only from configured proxies.
- [ ] Secrets are supplied at runtime and are absent from Git, frontend bundles, images, and logs.
- [ ] API errors do not disclose stack traces or internal configuration.
- [ ] Backups can be restored, and update and monitoring procedures are defined for production.

## 17. Out of Scope

The initial security scope does not include:

- Public registration or self-service account creation.
- Public user CRUD endpoints.
- Separate athlete group-reassignment UI.
- JWT-based authentication.
- MFA.
- Public business functionality.
- Introducing Redis or other infrastructure without a demonstrated need.

Initial users, groups, and relationships are provisioned manually. The schema and service boundaries must support future management screens without redesign. Athlete parent accounts and multiple athlete profiles per athlete account are not implemented now.

## 18. Open Decisions

The architecture is agreed. Verify these implementation details before production:

1. Benchmark the configured Argon2id parameters (19 MiB, 2 iterations, parallelism 1) on the Raspberry Pi before production.
2. Verify login/session/logout, CSRF initialization and refresh, inactive-account invalidation, the 14-day rolling idle timeout, and session revocation with end-to-end tests.
3. Configure and verify the production `SESSION_COOKIE_NAME` and `SESSION_COOKIE_SECURE` settings behind the trusted Nginx proxy.
4. Verify login rate limiting and real client-IP handling through the configured trusted proxy chain.
5. Provision the initial administrator and coach/group/athlete relationships using the local administrative procedure; verify that each ATHLETE account has exactly one athlete association.
