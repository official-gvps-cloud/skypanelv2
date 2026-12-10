# API Key Management & Rotation

SkyPanelV2 provides user and admin API key management with active rotation capabilities.

> **Back to**: [Security Overview](../SECURITY.md) · [Features Overview](../FEATURES.md)

---

## Overview

Users and administrators can generate, manage, revoke, and actively **rotate** API keys used for programmatic access to the SkyPanelV2 REST API.

Key rotation invalidates the existing secret token and issues a new token while preserving key metadata, description, and assigned scopes.

---

## Management UI & Operations

The API key management interface lives in `src/components/settings/ApiKeysPanel.tsx` (for users) and `src/components/admin/ApiKeysPanel.tsx` (for admins).

### Key Features

1. **Generation**: Create new API keys with custom labels and specific permission scopes.
2. **Rotation (`POST /api/auth/api-keys/:id/rotate`)**: Instantly revokes the old secret key and returns a newly generated secret key.
3. **Revocation**: Deactivate keys immediately without deleting historic activity logs.
4. **Scope Control**: Restrict API keys to specific resource endpoints (e.g. `vps:read`, `vps:write`, `hosting:manage`).

---

## Backend Endpoints & Route Layer

Routes live in `api/routes/apiKeys.ts`:

- `GET /api/api-keys`: List all active API keys for the current user/organization.
- `POST /api/api-keys`: Create a new API key.
- `POST /api/auth/api-keys/:id/rotate`: Rotate an existing API key.
- `DELETE /api/api-keys/:id`: Revoke an API key.

---

## Security & Audit Logging

- Secret keys are hashed before storage; plain text keys are shown only once upon creation or rotation.
- Every API key creation, rotation, and revocation is recorded in the activity log (`activity_logs` table) via `api/services/activityLogger.ts`.
