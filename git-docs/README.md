# Engineering Docs Index

Internal engineering documentation for SkyPanelV2 — architecture, backend/frontend layout, database schema, security, deployment, operational runbooks, and feature references.

> Public-facing material (legal docs, generated OpenAPI spec) lives in [`../docs/`](../docs/), not here.
>
> Coding conventions previously kept in `.github/instructions/` now live in the Backend, Frontend, and Database guides — see the "authoring conventions" sections linked below.

## Top-level guides

| Document | Description |
|---|---|
| [Architecture](./ARCHITECTURE.md) | High-level system architecture and data flow |
| [Backend layout](./BACKEND.md) | `api/` directory layout, route map, and [route authoring conventions](./BACKEND.md#route-authoring-conventions) |
| [Frontend layout](./FRONTEND.md) | `src/` directory layout, route map, and [frontend authoring conventions](./FRONTEND.md#frontend-authoring-conventions) |
| [Database schema](./DATABASE.md) | PostgreSQL schema reference and [migration authoring conventions](./DATABASE.md#migration-authoring-conventions) |
| [Security](./SECURITY.md) | Fraud prevention, FraudLabsPro checks/IP decisions, cPFence (server-side), auth |
| [Features index](./FEATURES.md) | Feature inventory and status |
| [Development setup](./DEVELOPMENT.md) | Local dev environment and run instructions |
| [Build & deployment](./DEPLOYMENT.md) | PM2, Vercel, env configuration |
| [Uncloud (Docker)](./UNCLOUD.md) | Uncloud deploy: HTTPS, Compose stack, env, migrations |
| [Egress-transfer billing](./EGRESS_BILLING.md) | Egress credit and overage billing design |
| [PayRam testnet testing](./payram-testnet-testing.md) | End-to-end top-up testing on Sepolia with zero real money |
| [CLI (TUI)](./CLI.md) | `skypanel` admin console (Bun package) |
| [Project structure](./PROJECT_STRUCTURE.md) | Repo file-tree map |

## Operational runbooks

| Document | Description |
|---|---|
| [Production Checklist](./operational/production-checklist.md) | Pre-deployment checklist (~60 items) |
| [Pre-Release Verification](./operational/pre-release-verification.md) | Verification procedure before every release |
| [Rollout Checklist](./operational/rollout-checklist.md) | Step-by-step deployment and rollback |
| [Infrastructure Verification](./operational/infrastructure-verification.md) | Proxy, PM2, health, TLS verification |
| [Migration Verification](./operational/migration-verification.md) | Database migration procedures |

## Security

| Document | Description |
|---|---|
| [Security Policy](./security/POLICY.md) | Vulnerability reporting, dependency audit gates, SBOM, CORS |
| [XSS Protection](./security/XSS_PROTECTION.md) | XSS protection implementation record |

## Dependency management

| Document | Description |
|---|---|
| [Dependency Review](./dependency/review.md) | Weekly dependency review process |
| [Dependency Analysis](./dependency/analysis.md) | Unused dependency analysis report |

## Feature references

| Document | Description |
|---|---|
| [Linode Coverage Matrix](./features/linode-coverage-matrix.md) | Frontend-to-API-to-Linode mapping |
| [Linode Feature Roadmap](./features/linode-feature-roadmap.md) | Feature parity and backlog |
| [Enhance Hosting Coverage](./features/enhance-hosting-coverage.md) | Enhance API operation coverage matrix |
| [Notification Consolidation](./features/notification-consolidation.md) | Notification route consolidation plan |
| [Session Management](./features/session-management.md) | View & remotely revoke signed-in sessions (stable-jti + token blacklist design) |
| [Volumes User Flow](./features/volumes-user-flow.md) | Block storage volume management |
| [Reserved IPs](./features/reserved-ips.md) | Reserved public IPv4 sales, pricing, and billing |
| [App Platform](./features/app-platform.md) | Ploi-like PaaS on dedicated Linodes (Docker, GitHub App, monthly prepaid) |
| [VPS Rescue Mode](./features/vps-rescue-mode.md) | VPS rescue mode provisioning and flow |
| [API Key Rotation](./features/api-key-rotation.md) | Rotate active user API keys |
