# @sapl/nestjs Demo

Demo application for [`@sapl/nestjs`](https://github.com/heutelbeck/sapl-nestjs) showing every feature of the library: basic authorization, content filtering, the unified constraint handler model (DECISION / INPUT / OUTPUT / ERROR signals; runner / consumer / mapper shapes), resource replacement, advice vs obligations, service-level enforcement, and streaming SSE with continuous authorization. All endpoints work with plain `curl` except the export endpoints, which require a JWT from Keycloak. The source files have comprehensive JSDoc -- read the code for the full story.

## Architecture

![Architecture](https://raw.githubusercontent.com/heutelbeck/sapl-nestjs-demo/main/docs/architecture.svg)

## Prerequisites

- Node.js 22+
- Docker (for Keycloak and SAPL Node 5.0.0, image `ghcr.io/heutelbeck/sapl-node:5.0.0-SNAPSHOT`)

## Quick Start

```bash
docker compose up -d
npm install
npm run start:dev
```

Keycloak takes about 30 seconds to import the realm on first start. Wait until `curl -s http://localhost:8080/realms/demo` returns JSON before running the app.

Swagger UI: http://localhost:3000/api-docs

## Endpoints

### Basic Authorization

```bash
curl -s http://localhost:3000/api/hello | jq
```

### Content Filtering

```bash
# SSN blackened (last 4 visible)
curl -s http://localhost:3000/api/constraints/patient | jq

# Blacken + delete + replace combined
curl -s http://localhost:3000/api/constraints/patient-full | jq
```

### Constraint Handlers

```bash
# DECISION runner -- logs to server console
curl -s http://localhost:3000/api/constraints/logged | jq

# OUTPUT consumer -- records to audit trail
curl -s http://localhost:3000/api/constraints/audited | jq
curl -s http://localhost:3000/api/constraints/audit-log | jq

# OUTPUT mapper -- redacts fields
curl -s http://localhost:3000/api/constraints/redacted | jq

# OUTPUT mapper -- filters array by classification
curl -s http://localhost:3000/api/constraints/documents | jq

# DECISION runner -- publishes a policy timestamp into request-scoped CLS state
curl -s http://localhost:3000/api/constraints/timestamped | jq

# ERROR consumer + ERROR mapper -- error pipeline
curl -s http://localhost:3000/api/constraints/error-demo | jq
```

### Advanced Patterns

```bash
# PDP replaces the controller's return value entirely
curl -s http://localhost:3000/api/constraints/resource-replaced | jq

# Advice (best-effort) -- unhandled advice does NOT deny access
curl -s http://localhost:3000/api/constraints/advised | jq

# @PostEnforce with ctx.returnValue -- policy sees the actual return data
curl -s http://localhost:3000/api/constraints/record/42 | jq

# Unhandled obligation -- fail-fast (403 despite PERMIT)
curl -s http://localhost:3000/api/constraints/unhandled | jq

# @PostEnforce deny path -- a @Catch(ForbiddenException) filter shapes the response
curl -s http://localhost:3000/api/constraints/audit | jq
```

### Service-Level Enforcement

```bash
# Basic service-level @PreEnforce
curl -s http://localhost:3000/api/services/patients | jq

# Find patient by name (logAccess obligation)
curl -s 'http://localhost:3000/api/services/patients/find?name=Jane' | jq

# @PostEnforce on service -- SSN blackened
curl -s http://localhost:3000/api/services/patients/P-001 | jq

# Mapping handler on service return -- redacts ssn + insurance
curl -s http://localhost:3000/api/services/patients/P-001/summary | jq

# Combined: log + filter by classification
curl -s 'http://localhost:3000/api/services/patients/search?q=healthy' | jq

# Argument manipulation -- amount capped at 5000 by policy
curl -s -X POST 'http://localhost:3000/api/services/transfer?amount=10000' | jq
curl -s -X POST 'http://localhost:3000/api/services/transfer?amount=3000' | jq
```

### Streaming Authorization (SSE)

The policy cycles based on the current second: 0-19 permit, 20-39 closed, 40-59 permit.
In the closed window the `stream:terminate` action is denied and the `stream:suspend`
action is suspended.

```bash
# Terminates permanently on first DENY
curl -N http://localhost:3000/api/streaming/heartbeat/till-denied

# Silently drops events while suspended, resumes on PERMIT
curl -N http://localhost:3000/api/streaming/heartbeat/silent-suspending

# Sends ACCESS_SUSPENDED / ACCESS_GRANTED frames on transitions
curl -N http://localhost:3000/api/streaming/heartbeat/observed-suspending
```

### Export Data (JWT Required)

The only endpoints requiring authentication. The policy uses `<jwt.token>` to extract claims from the Bearer token and matches the clinician's `pilotId` against the requested `pilotId`. This demonstrates real ABAC where the PDP inspects identity attributes.

**How JWT flows through the system:** NestJS validates the JWT via Passport/JWKS. The `@PreEnforce` decorator passes the raw token to the PDP via the `secrets` callback. The SAPL policy reads `<jwt.token>.payload.pilotId` to make the authorization decision.

**Sealed secrets:** SAPL Node 5.0.0 accepts the secrets of a subscription only sealed for one of its keys. The demo application seals them itself: `src/app.module.ts` sets `secretsSealingKey` to the public key in `keys/demo-pdp.pub.jwk`, so the bearer token leaves the application as an `ENC[...]` token that only the node can open. `docker-compose.yml` mounts `keys/` into the node and names the private key `keys/demo-pdp.jwk` in its keyring (`IO_SAPL_PDP_EMBEDDED_SECRETS_PRIVATEKEYPATHS_0`). The node does not accept secrets in clear text. Without `secretsSealingKey` the client does not send the token at all: the call to the PDP fails, the export method does not run and the endpoint answers with an error.

**The key pair in `keys/` is a demo key.** Its private part is public in this repository, so it protects nothing. Never use it outside this demo. A real node gets a key pair of its own, keeps the private key secret and hands only the public key to its clients:

```bash
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD/keys:/out" ghcr.io/heutelbeck/sapl-node:5.0.0-SNAPSHOT bundle keygen-secrets -o /out/my-pdp
```

`SAPL_PDP_SECRETS_SEALING_KEY_FILE` names the file of the public key the application seals to (default `keys/demo-pdp.pub.jwk`).

**No TLS is a demo shortcut.** The node of this demo listens without TLS on `localhost` (`SERVER_SSL_ENABLED=false` in `docker-compose.yml`). `@sapl/nestjs` does not build a client for a connection without TLS, so `src/app.module.ts` sets `allowInsecureConnections: true`, and the application logs a warning at the start. A real deployment gives the node a certificate, uses an `https://` base URL or a `tls` block, and leaves the option out.

**Keycloak** starts automatically with `docker compose up -d` on port 8080 (admin/admin). The `demo` realm has pre-configured test users:

| Username     | Password | Role        | Pilot ID |
|--------------|----------|-------------|----------|
| clinician1   | password | CLINICIAN   | 1        |
| clinician2   | password | CLINICIAN   | 2        |
| participant1 | password | PARTICIPANT | 1        |
| participant2 | password | PARTICIPANT | 2        |

```bash
# Get a token
TOKEN=$(curl -s -X POST 'http://localhost:8080/realms/demo/protocol/openid-connect/token' -H 'Content-Type: application/x-www-form-urlencoded' -d 'grant_type=password' -d 'client_id=demo-app' -d 'client_secret=dev-secret' -d 'username=clinician1' -d 'password=password' | jq -r '.access_token')

# Permitted: clinician1 (pilotId=1) accessing pilot 1 data
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/exportData/1/1 | jq

# Denied: clinician1 (pilotId=1) accessing pilot 2 data
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/exportData/2/1 | jq

# Custom deny response via exception filter -- structured JSON instead of 403
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/exportData2/2/1 | jq
```

## Reference

### Endpoint Reference

| Path | Decorator | Auth | Description |
|------|-----------|------|-------------|
| GET /api/hello | Manual | None | `PdpService.decideOnce()` |
| GET /api/exportData/:p/:s | `@PreEnforce` | JWT | Custom resource builder, ABAC |
| GET /api/exportData2/:p/:s | `@PreEnforce` | JWT | Custom deny response (exception filter) |
| GET /api/constraints/patient | `@PreEnforce` | None | Blacken SSN |
| GET /api/constraints/patient-full | `@PreEnforce` | None | Blacken + delete + replace |
| GET /api/constraints/logged | `@PreEnforce` | None | DECISION runner |
| GET /api/constraints/audited | `@PreEnforce` | None | OUTPUT consumer |
| GET /api/constraints/audit-log | None | None | View audit trail (auxiliary) |
| GET /api/constraints/redacted | `@PreEnforce` | None | OUTPUT mapper |
| GET /api/constraints/documents | `@PreEnforce` | None | OUTPUT mapper (filter by classification) |
| GET /api/constraints/timestamped | `@PreEnforce` | None | DECISION runner (publishes to CLS) |
| GET /api/constraints/error-demo | `@PreEnforce` | None | ERROR consumer + ERROR mapper |
| GET /api/constraints/resource-replaced | `@PreEnforce` | None | PDP resource replacement |
| GET /api/constraints/advised | `@PreEnforce` | None | Advice (best-effort) |
| GET /api/constraints/record/:id | `@PostEnforce` | None | ctx.returnValue |
| GET /api/constraints/unhandled | `@PreEnforce` | None | Unhandled obligation (fail-fast) |
| GET /api/constraints/audit | `@PostEnforce` | None | Custom deny response (exception filter) |
| GET /api/services/patients | `@PreEnforce` | None | Service-level basic enforcement |
| GET /api/services/patients/find | `@PreEnforce` | None | Find patient (logAccess) |
| GET /api/services/patients/search | `@PreEnforce` | None | Combined: log + filter |
| GET /api/services/patients/:id | `@PostEnforce` | None | @PostEnforce on service |
| GET /api/services/patients/:id/summary | `@PreEnforce` | None | Mapping handler on service |
| POST /api/services/transfer | `@PreEnforce` | None | Argument manipulation |
| SSE /api/streaming/heartbeat/till-denied | `@StreamEnforce` (action `stream:terminate`) | None | DENY terminates the stream |
| SSE /api/streaming/heartbeat/silent-suspending | `@StreamEnforce` (action `stream:suspend`) | None | Drop heartbeats silently while suspended; resume on PERMIT |
| SSE /api/streaming/heartbeat/observed-suspending | `@StreamEnforce({ signalTransitions: true })` (action `stream:suspend`) | None | Same drop semantics plus ACCESS_SUSPENDED / ACCESS_GRANTED frames via `TransitionSignals` |

### Constraint Handler Reference

A handler provider implements one method, `getHandlers(constraint): ScopedHandler[]`, and is
registered with `@SaplConstraintHandler('provider')`. Each returned `ScopedHandler` binds a
`handler` to a `signal` (lifecycle point), a `shape` (runner / consumer / mapper), and a
`priority`. One provider can return several handlers across different signals.

| Signal | Shape | Handler value | Demo handler |
|--------|-------|---------------|--------------|
| `decision` | `runner` | `() => void` (side effect on decision) | `LogAccessHandler`, `InjectTimestampHandler` |
| `input` | `mapper` | `(args) => args` (rewrite method arguments) | `CapTransferHandler` |
| `output` | `consumer` | `(value) => void` (inspect the response) | `AuditTrailHandler` |
| `output` | `mapper` | `(value) => any` (transform/filter the response) | `RedactFieldsHandler`, `ClassificationFilterHandler` |
| `error` | `consumer` | `(error) => void` (observe the error) | `NotifyOnErrorHandler` |
| `error` | `mapper` | `(error) => Error` (transform the error) | `EnrichErrorHandler` |

### Policy Reference

| Policy | Effect | Description |
|--------|--------|-------------|
| permit-read-hello | PERMIT | Any request, action "read", resource "hello" |
| permit-clinician-export | PERMIT | Clinician pilotId match, time-gated (JWT) |
| permit-read-patient | PERMIT + obligation | Blackens SSN via filterJsonContent |
| permit-patient-full | PERMIT + obligation | Blacken + delete + replace combined |
| permit-logged | PERMIT + obligation | logAccess (decision runner) |
| permit-audited | PERMIT + obligation | auditTrail (output consumer) |
| permit-redacted | PERMIT + obligation | redactFields (output mapper) |
| permit-documents | PERMIT + obligation | filterByClassification (output mapper) |
| permit-timestamped | PERMIT + obligation | injectTimestamp (decision runner) |
| permit-error-handling | PERMIT + obligation | notifyOnError + enrichError (error pipeline) |
| permit-replaced | PERMIT + transform | PDP replaces the resource entirely |
| permit-advised | PERMIT + advice | logAccess + unhandled advice (best-effort) |
| permit-read-record | PERMIT | Reads records (@PostEnforce) |
| permit-read-audit | PERMIT | Reads audit logs (@PostEnforce) |
| permit-read-secret | PERMIT + obligation | Unknown obligation type (fail-fast) |
| permit-service-list-patients | PERMIT | Lists patients (service-level) |
| permit-service-find-patient | PERMIT + obligation | logAccess on service method |
| permit-service-patient-detail | PERMIT + obligation | Blackens SSN (@PostEnforce) |
| permit-service-patient-summary | PERMIT + obligation | redactFields on ssn + insurance |
| permit-service-search-patients | PERMIT + obligation | logAccess + filterByClassification |
| permit-service-transfer | PERMIT + obligation | capTransferAmount + logAccess |
| streaming-heartbeat-time-based | PERMIT + obligation | Time-based cycling + logAccess |

## Stopping

```bash
docker compose down
```

## License

Apache-2.0
