# Security Summary

**Reviewed Files**: 19
**Issues Resolved**: 11

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Static OTP Bypass & Missing Expiry Check | `src/server/api.ts` | 305 | Any non-production deployment accepted a fixed `123456` code for OTP sign-in and did not validate OTP expiration or protect admin accounts from OTP targeting. | High | Fixed | Removed the static demo code bypass, switched OTP generation to `crypto.randomInt`, enforced expiry and constant-time comparison, and blocked OTP sign-in for email and administrator accounts. |
| Hardcoded Development Signing Secret | `src/server/api.ts` | 23 | When `JWT_SECRET` was unset in development, session tokens were signed with a fixed literal string. | High | Fixed | Replaced the literal fallback with an ephemeral 256-bit random secret generated per server startup via `randomBytes(32)`, while keeping strict 32+ character `JWT_SECRET` enforcement in production. |
| Browser Session Token Storage | `src/context/AppContext.tsx` | 132 | Session Bearer tokens were persisted to browser `localStorage`, increasing exposure if browser storage were accessed by untrusted script. | Medium | Fixed | Moved `authToken` strictly to React in-memory state and cleared any legacy stored token on startup and sign-out. |
| Cross-Vehicle Driver Management | `src/server/db.ts` | 1801 | Updating or deleting a driver assignment queried `vehicle_drivers` solely by driver record ID without confirming it belonged to the authorized owner's `:id` vehicle. | High | Fixed | Scoped `updateDriverStatus` SQL `UPDATE`/`DELETE` statements and in-memory lookups by `vehicle_id`, and passed `vehicle.id` from the route handler. |
| Reporter Identity Disclosure on Alert Action | `src/server/api.ts` | 1197 | Responding to an alert via `POST /api/alerts/:id/action` returned the full report object including confidential `reporterId` and `idempotencyKey` fields. | High | Fixed | Stripped `reporterId` and `idempotencyKey` from the response payload before returning the updated alert record. |
| Unsafe Image & Link URL Schemes | `src/server/api.ts` | 52 | Alert photos, ownership verification URLs, and community hazard photos accepted arbitrary URL schemes (including `javascript:` or inline `image/svg+xml` payloads) and were rendered directly in `<img src>` and `<a href>`. | High | Fixed | Added server-side `sanitizeSafeMediaUrl` and client-side `isSafeMediaUrl` checks (`src/utils/safeUrl.ts`) restricting media to `http(s)://` URLs and raster `PNG`/`JPEG`/`WEBP`/`GIF` base64 images across API routes and UI screens (`AlertsScreen.tsx`, `HomeScreen.tsx`, `LiveRouteMap.tsx`). |
| Account Phone / Email Reassignment Conflict | `src/server/api.ts` | 711 | `PATCH /api/user/preferences` allowed updating `phone` without verifying uniqueness against existing accounts or protecting login email identifiers. | Medium | Fixed | Added uniqueness checks returning `409 Conflict` when another user owns the number and blocked reassigning login email identifiers via preferences. |
| Partial API Key Prefix Exposure | `src/server/freeroute.ts` | 78 | `GET /api/map/status` included the first 8 characters of the configured FreeRoute API key in its response. | Low | Fixed | Removed `keyPrefix` from `checkFreeRouteHealth()` so only boolean configuration and reachability status are returned. |
| Missing Auth & AI Rate Limiting | `src/server/api.ts` | 89 | Authentication and Gemini AI routes had no request rate limits, allowing automated brute-force or quota-exhaustion bursts. | Medium | Fixed | Added sliding-window `authRateLimiter` and `aiRateLimiter` middleware across auth and AI routes plus MIME allowlisting on `POST /api/ai/extract-plate`. |
| Unvalidated Client IP Header Forwarding | `src/server/freeroute.ts` | 435 | `resolveNetworkLocation` accepted forwarded IP strings without validating IP format or blocking link-local/carrier-grade ranges before constructing outbound lookup URLs. | Medium | Fixed | Validated addresses with `node:net`'s `isIP()` and expanded private/reserved range filtering (loopback, `169.254.0.0/16`, `0.0.0.0/8`, `100.64.0.0/10`, RFC 1918, ULA). |
| Supabase Privilege & Policy Hardening | `src/db/schema.sql` | 225 | Public sequences and future default tables lacked explicit privilege revocations for `anon`/`authenticated`, and hazard inserts lacked a minimum title check at the database layer. | Medium | Fixed | Revoked sequence and future default table privileges from `anon` and `authenticated`, enforced minimum title length in `map_hazards_insert_own_reporter`, and synchronized `ensureSupabaseRlsSecurity()` in `src/server/db.ts`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Supabase Row-Level Security | `src/db/schema.sql` | Row-Level Security is enabled on all 12 tables with privileges revoked from `anon` and `authenticated`; live PostgREST checks return `401` across all base tables while `map_hazards_public` omits `reporter_id` and computes `can_delete` per signed-in reporter. |
| Database Queries | `src/server/db.ts` | All PostgreSQL queries use parameterized placeholders (`$1`, `$2`, ...) so user-supplied filters and identifiers cannot alter SQL syntax. |
| Password Hashing & Verification | `src/server/api.ts` | User passwords are hashed with per-user random salts via `scrypt` and verified with constant-time `timingSafeEqual`. |
| Server-Side Secrets | `src/server/gemini.ts` | Gemini, FreeRoute, and database connection credentials stay strictly in server `process.env` variables and are never sent to the browser. |
| Security Response Headers | `server.ts` | Express disables `X-Powered-By` and sends `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`. |
| Dependency Audit | `package.json` | Ran `bun audit` across 297 locked packages with zero known vulnerabilities found. |

## PoC Verification

### Static OTP Bypass & Missing Expiry Check

#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Authentication / Static Verification Code |
| Impact | High |
| Affected File | `src/server/api.ts:305` |
| Test Scenario | `POST /api/auth/verify-otp` with `{ "phone": "+447700900999", "code": "123456" }` |

#### How It Was Fixed
Removed the `123456` non-production fallback, generated codes with `crypto.randomInt`, enforced OTP expiration and constant-time equality checks, and blocked email or admin account lookups on OTP endpoints.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request enters `POST /api/auth/verify-otp` through `authRateLimiter` (`src/server/api.ts:289`) | Types and non-empty strings validated |
| 2 | Fetches latest unverified OTP row and checks expiration and `safeTimingEqual(String(otpRecord.code), cleanCode)` (`src/server/api.ts:321`) | Static `123456` fails lookup/match |
| 3 | Handler returns HTTP `401` (`Invalid or expired verification code.`) | **Handled Safely** |

#### Conclusion
**Fix Verified** - Static passcodes and expired codes can no longer mint authenticated session tokens.

---

### Cross-Vehicle Driver Management Check

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Resource Scope Check |
| Impact | High |
| Affected File | `src/server/db.ts:1801` |
| Test Scenario | Owner of `veh_ford_001` (`usr_alex_001`) sends `POST /api/vehicles/veh_ford_001/drivers/vd_002/remove` targeting driver record `vd_002` belonging to `veh_leaf_002` |

#### How It Was Fixed
Scoped `db.updateDriverStatus` queries by both driver record ID and `vehicle_id`, and passed the verified owner's `vehicle.id` from `src/server/api.ts:895`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `authenticateUser` verifies `usr_alex_001` and checks `vehicle.verifiedOwnerId === user.id` (`src/server/api.ts:887`) | Caller verified only for `veh_ford_001` |
| 2 | `db.updateDriverStatus('vd_002', 'remove', 'veh_ford_001')` executes `DELETE FROM vehicle_drivers WHERE id = $1 AND vehicle_id = $2` (`src/server/db.ts:1819`) | Zero rows match both `vd_002` and `veh_ford_001` |
| 3 | Route returns HTTP `404` (`Driver record not found or update failed`) without modifying `veh_leaf_002` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Vehicle owners can modify or remove driver records strictly within their own verified vehicle.

---

### Unsafe Image & Link URL Schemes

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe URL Scheme / Active Script Content in Media |
| Impact | High |
| Affected File | `src/server/api.ts:52` |
| Test Scenario | `POST /api/reports` with `photoUrl: "javascript:alert(1)"` and `POST /api/map/hazards` with `imageUrl: "data:image/svg+xml;base64,..."` |

#### How It Was Fixed
Added `sanitizeSafeMediaUrl` on the backend and `isSafeMediaUrl` in `src/utils/safeUrl.ts` on the frontend so only `http(s)://` URLs and base64 raster images (`png`, `jpeg`, `webp`, `gif`) are accepted or rendered.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request payload arrives at `POST /api/reports` (`src/server/api.ts:988`) or `POST /api/map/hazards` (`src/server/api.ts:1628`) | Media field passed to `sanitizeSafeMediaUrl` |
| 2 | `SAFE_RASTER_DATA_IMAGE_RE` rejects `data:image/svg+xml` and `new URL(...)` protocol check rejects `javascript:` (`src/server/api.ts:57`) | Returns `{ ok: false }` |
| 3 | Endpoint responds with HTTP `400`; frontend components also skip rendering any unsafe URL via `isSafeMediaUrl` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Scriptable `javascript:` links and SVG data URIs are blocked both on submission and before UI rendering.

---

### Reporter Identity Disclosure on Alert Action

#### Summary
| Field | Value |
|---|---|
| Issue Type | Confidential Data Exposure |
| Impact | High |
| Affected File | `src/server/api.ts:1197` |
| Test Scenario | Authenticated driver calls `POST /api/alerts/rep_004/action` with `{ "action": "resolve" }` |

#### How It Was Fixed
Removed `reporterId` and `idempotencyKey` from the alert object before serializing the JSON response.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Recipient authorization and status update complete (`src/server/api.ts:1182`) | Report fetched from database |
| 2 | Destructuring omits `reporterId` and `idempotencyKey` (`src/server/api.ts:1197`) | Sensitive reporter field scrubbed |
| 3 | Response returns HTTP `200` with `hasReporterId: false` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Drivers acknowledging or disputing an alert never receive the reporter's account identifier.

---

### Supabase Row-Level Security Enforcement

#### Summary
| Field | Value |
|---|---|
| Issue Type | Direct Database API Access Controls |
| Impact | High |
| Affected File | `src/db/schema.sql:205` |
| Test Scenario | Direct Supabase PostgREST `GET` requests across all 12 tables and `map_hazards_public` using the publishable `anon` key |

#### How It Was Fixed
Enabled Row-Level Security on all 12 tables, revoked table/sequence/default privileges from `anon` and `authenticated`, restricted `map_hazards` deletes and inserts to `auth.uid()::text` matching `reporter_id` with a non-empty title, and exposed public hazard pins exclusively through the `map_hazards_public` view.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `anon` request hits `/rest/v1/users`, `/rest/v1/reports`, `/rest/v1/map_hazards`, and the remaining 9 tables | PostgreSQL permission revocations and RLS deny access (`401`) |
| 2 | Request hits `/rest/v1/map_hazards_public` | View omits `reporter_id` and returns `can_delete: false` (`200`) |
| 3 | Verified across live Supabase project | **Handled Safely** |

#### Conclusion
**Fix Verified** - Direct Supabase API queries using the browser key cannot read private tables, inspect `reporter_id`, or modify another user's hazard pin.
