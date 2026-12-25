# WACRM SaaS context

**Tenant identifier: `account_id` → `public.accounts.id`.** A workspace is a tenant. Its subscription covers the workspace, including its owner, admins, agents and viewers. Changing the owner leaves the subscription with the same account.

This document describes repository behavior through [migration 079](../supabase/migrations/079_subscription_activity.sql). Check the target environment separately for applied migrations and deployment status. [Database relationships](database.md) includes the subscription relationships through 079. See [Super Admin setup](super-admin.md) for configuration and operator steps.

## Where requests get their authority

WACRM uses the Next.js App Router, Supabase Auth, PostgreSQL with row-level security (RLS), and Supabase Storage. The product console and tenant CRM share sign-in but use different authorization paths.

| Entry point | Identity and scope |
| --- | --- |
| CRM pages and session APIs | [getCurrentAccount and requireRole](../src/lib/auth/account.ts) resolve the signed-in user's profile, account and role. Use the session client, RLS and [role checks](../src/lib/auth/roles.ts). Never trust a submitted workspace ID as proof of membership. |
| Super Admin | [isSuperAdmin](../src/lib/auth/super-admin.ts) compares the verified Supabase user UUID against the trimmed server setting `SUPER_ADMIN_USER_ID`. Blank disables access. A workspace role or user metadata cannot grant this privilege. Pages and privileged actions check independently of middleware. |
| Public API | [requireApiKey](../src/lib/auth/api-context.ts) resolves a live bearer key and required scopes. Use `ctx.accountId` from `api_keys.account_id` for every tenant query. The key creator is attribution only. |
| WhatsApp delivery | The [inbound webhook](../src/app/api/whatsapp/webhook/route.ts) checks Meta's signature and resolves the receiving configuration. Carry its `account_id` into subsequent processing. |

The [service-role client](../src/lib/flows/admin-client.ts) bypasses RLS. Keep its credentials server-only. Scope reads, writes, joins, cache keys and background work to the resolved account. Cross-account operations belong behind an explicit platform check. For a table without `account_id`, establish tenancy through its parent before reading or changing a row. Validate both sides of a relationship even when the supplied UUID exists.

## Console and product owner

[Middleware](../src/middleware.ts) sends the product owner to `/super-admin`, redirects CRM pages and join links there, and returns 403 for CRM API requests carrying that session. Health and WhatsApp webhook routes remain available, as do authentication callback and password recovery. Ordinary signed-in users attempting the console return to `/dashboard`. The [CRM layout](../src/app/(dashboard)/layout.tsx) also checks the product owner.

The product owner uses a dedicated login. After normal signup, [detach-product-owner.sql](../scripts/detach-product-owner.sql) is a separate administrative step. It archives the membership in `wacrm_private.archived_memberships` and removes the live profile while retaining the Auth user, account and CRM records. It checks sole ownership, teammates, open invitations and assigned deals. Changing the environment variable alone neither performs nor reverses detachment. The [directory](../src/app/super-admin/directory.ts) excludes the configured owner and their workspace.

| Super Admin page | Implemented behavior |
| --- | --- |
| [Dashboard](../src/app/super-admin/page.tsx) | Read-only monitoring of other workspaces, including self-signups and invitations regardless of billing. Active means a current member checked in during the past seven days. Subusers exclude owners. Pending team invitations exclude accepted and expired links. |
| [Users](../src/app/super-admin/users/page.tsx) | Searchable profile cards, email invitations, direct confirmed login creation, name and member-role edits, sign-in email changes, password resets and confirmed deletion. Creating a new workspace creates an owner. Existing workspaces accept admin, agent or viewer. Ownership transfer follows the membership RPC. |
| [Packages](../src/app/super-admin/packages/page.tsx) | Private [offer grid](../src/app/super-admin/packages/package-grid.tsx) with search, duration and availability filters and read-only previews. Create, duplicate, edit or retire offers. Active package counts use current coverage. Monthly equivalents divide the full price by calendar months for display only. Copies omit the source ID and revision and use the existing insert action. |
| [Subscriptions](../src/app/super-admin/subscriptions/page.tsx) | Workspace coverage, assignment, trials, renewal, saved settings, suspension, notes and activity history. Both pages link to one another. Old Packages links with workspace search or pagination parameters redirect here. |

The [shared server loader](../src/app/super-admin/packages/data.ts) uses the workspace directory, catalog and term snapshots for the two lists. Each page verifies Super Admin identity before loading data. Only Subscriptions loads administrative states and activity. Catalog and booking actions refresh both routes.

Each workspace has a **Details** link to `/super-admin/subscriptions/[accountId]`. The [detail page](../src/app/super-admin/subscriptions/[accountId]/page.tsx) verifies Super Admin access before the [account-scoped loader](../src/app/super-admin/subscriptions/data.ts) reads the owner email, subscription terms, administrative state and activity. Current, scheduled and historical terms use their own snapshots. Missing settings display as **Unspecified**. Administrative notes include standalone notes and notes attached to suspensions. The activity timeline also shows booking and reactivation reasons.

The [shared subscription controls](../src/app/super-admin/subscriptions/subscription-actions.tsx) appear on the list and detail pages. They offer renewal of the latest ordinary package or scheduling of a different package after the last booked expiry. Booking, suspension and reactivation require confirmation and a reason in the UI and server actions. Standalone notes require text. Pending forms disable submission. The booking RPCs check the previous term and package revision. Administrative changes check the event version. Both write to the existing activity history.

For a pre-078 schema, the term loader retries without `is_trial` only when PostgreSQL reports that specific missing column. If Supabase cannot find `subscription_admin_state` or activity history fails to load, Subscriptions displays coverage in read-only mode. A missing state view leaves manual suspension counts unavailable. Apply the remaining migrations in order to enable all actions.

The [subscription listing](../src/app/super-admin/subscriptions/listing.ts) counts workspaces before search and filtering. Active subscriptions counts the Active lifecycle state. Trials have a separate card. Expiring soon includes trials and ordinary terms with 1–30 days left. Suspended includes manual and expiry-policy suspension, counting each workspace once. These indicators can overlap. Package cards count all current terms, including trials. The lifecycle resolver measures remaining UTC days to the current exclusive expiry, independent of later bookings. Ended terms have zero days left. Unassigned workspaces show a dash.

**Three distinct states matter.** Presence measures activity, Supabase email confirmation describes a login, and subscription dates describe coverage. None proves payment. An expired or unassigned workspace can currently use the CRM.

## Database relationships

| Relationship | Invariant |
| --- | --- |
| `accounts.owner_user_id → auth.users.id` | One owner per account, at most one owned account per login. The owner ID can change. |
| `profiles.user_id → auth.users.id`, `profiles.account_id → accounts.id` | At most one live profile per login. `account_role` determines membership privileges. `profiles.id` is a separate key used by `deals.assigned_to`. |
| `account_invitations.account_id`, `member_presence.account_id` | Invitations target a workspace. Count presence only when the user still belongs to that same workspace. |
| CRM records | Contacts, conversations, pipelines, deals, broadcasts, automations, flows, AI configuration and knowledge use workspace scope. Examples of inherited scope include `messages → conversations → accounts`, `pipeline_stages → pipelines → accounts` and `broadcast_recipients → broadcasts → accounts`. Legacy `user_id` fields often record authorship. |
| `whatsapp_config`, `api_keys`, `webhook_endpoints` | Each references an account. A workspace has at most one WhatsApp configuration and can have multiple keys and outbound endpoints. |
| `subscription_packages.id ← subscription_terms.package_id` | The catalog is global. Each term references one package and stores a JSONB snapshot of its agreed details. |
| `accounts.id ← subscription_terms.account_id` | Zero or more terms per tenant. Deleting the account cascades to its terms. Package references prevent deletion of a referenced offer. |

[017](../supabase/migrations/017_account_sharing.sql) introduced workspace membership, `is_account_member` and owner provisioning. Follow later replacements for [membership integrity](../supabase/migrations/047_account_membership_integrity.sql), [profile protections](../supabase/migrations/055_authz_membership_holes.sql) and [leaving or removing a member](../supabase/migrations/061_leave_account.sql). Leaving or removal can create a new personal account. It does not move the old workspace's subscription. Check explicit grants in 064, WhatsApp identity protection in 067, same-account deal validation in 068 and private Storage handling in 069.

### 071 · Privileged profile management

[071](../supabase/migrations/071_super_admin_profiles.sql) supports the [profile actions](../src/app/super-admin/profile-actions.ts) and [invitation action](../src/app/super-admin/actions.ts).

- `platform_profiles()` joins profiles to Auth for the authoritative email and confirmation flag. `sync_profile_login_email` mirrors email changes. Profile email is editable and unsuitable for identity checks.
- Direct creation uses Supabase Auth Admin. `finish_platform_signup` handles admin-controlled app metadata on insert or a subsequent metadata update. For a selected workspace it moves the new profile and removes only the personal workspace created in that transaction. An Auth invitation creates a new subscriber login. A team invitation uses the separate redemption path below.
- The server blocks editing or deleting the product owner as a CRM profile. `platform_delete_profile` locks and verifies login email, workspace and role. Storage ownership or remaining teammates for an owner block deletion. It reassigns legacy authorship in surviving workspaces and clears conversation assignments. **Deleting a sole owner deletes the workspace, including subscription history.** Review new author foreign keys and retention needs before extending this path.

### 072 · Catalog and subscription terms

[072](../supabase/migrations/072_subscription_packages.sql) enables RLS on both subscription tables and revokes direct access from anonymous and authenticated roles. The service role can read, insert and update packages, read terms and execute `add_subscription_term`. The [package actions](../src/app/super-admin/packages/actions.ts) supply the server-configured product owner ID.

- A package has a name, description, 1–120 calendar months, full-term decimal price, currency, 1–40 feature strings, availability and revision UUID. The editor defaults to INR. Uniqueness uses lowercase name, months and currency. Editing requires both the package ID and its revision and rotates the revision on success. A refreshed package revision closes an outdated editor. Assignment and renewal forms reset when available revisions or the latest booking change. Unavailable packages cannot be assigned or renewed. Existing terms retain their snapshots.
- The RPC locks the workspace, verifies an owner profile, excludes the product owner, checks the latest term ID and selected package revision, then appends a term. Stale submissions raise `P7201` or `P7202`. Use this path for renewals. Uniqueness on `(account_id, expires_on)` alone cannot prevent overlapping intervals.
- Start is the later of today in UTC and the last booked expiry. Add calendar months to obtain the exclusive end date. A six-month term starting 1 January covers through 30 June. An early renewal begins 1 July. Renewing after a lapse starts on the renewal date.

#### Subscription lifecycle

The [lifecycle resolver](../src/lib/subscriptions/lifecycle.ts) calculates status on read for one `account_id` and a UTC calendar date. It rejects mixed workspace histories. The list and detail loaders supply the complete booking history for each workspace. No status is persisted and no CRM access changes.

| Status | Rule |
| --- | --- |
| Unassigned | No term has started, including when only future bookings exist. |
| Trial | The current booking has `is_trial = true`. The stored dates define the full trial regardless of list price. |
| Active | An ordinary booking covers today. This includes free packages and legacy terms, even when the snapshot contains trial days. |
| Grace period | No term covers today and fewer than `grace_period_days` days have elapsed since the last term ended. The expiry date is the first grace day. |
| Suspended | Coverage and grace have ended and the last ended term specifies `expiry_action = suspend`. This is a display status only. |
| Expired | Coverage and grace have ended with any other or missing expiry action. |

- `current` uses `starts_on <= today < expires_on`. It takes precedence over any previous grace or suspension. Read `commercial_policies` from that snapshot or, during a lapse, from the most recently ended term (`previous`). Never substitute future or live catalog settings.
- The resolver returns [commercial policies](../src/lib/subscriptions/commercial-policies.ts) under `policies`. For missing keys, including legacy snapshots, `trialDays` and `gracePeriodDays` default to 0, `expiryAction` to `continue`, `supportLevel` to `standard`, and `allowEarlyRenewal`, `allowUpgrade` and `allowDowngrade` to true. Explicit false values survive. These defaults exist only in memory.
- `trialDays` reports the configured duration even on paid terms. Use lifecycle status to identify a running trial. The resolver returns the explicit trial record under `trial`, including after conversion or expiry. After grace, `continue` and `read_only` both show Expired while retaining their distinct actions. Only `suspend` shows Suspended. Permissions and expiry actions do not gate CRM access or booking operations.
- `expiringSoon` means 1–30 days remain in the current term. `scheduledRenewal` means at least one booking starts after today. Both indicators can appear together with Trial or Active. Search the subscription list by status or either indicator.
- `upcoming` lists future bookings in order. Keep `latest` as the last booked term for renewal checks and start dates. An early renewal leaves today's status and current package counts unchanged. See [lifecycle tests](../src/lib/subscriptions/lifecycle.test.ts).

### 073 · Team invitations and subscription retention

[073](../supabase/migrations/073_preserve_subscriptions_on_join.sql) replaces `redeem_invitation`. It locks the invitation and caller's membership and account, checks validity, and allows an eligible sole owner to leave an empty personal workspace for the invited workspace. **Any subscription term, including an expired one, blocks the move** because it would delete the old account. The procedure also checks teammates and CRM data. Extend this guard for new account-owned domain tables and keep the [migration regression test](../src/lib/auth/redeem-invitation-migration.test.ts) current.

### 074 · Package configuration

[074](../supabase/migrations/074_package_configuration.sql) adds four non-null JSONB objects to the existing global catalog. Each defaults to `{}`. The [editor specification and server validator](../src/app/super-admin/packages/configuration.ts) and database check constraints allow only known keys and types. Keep them aligned when adding fields.

| Section | Supported values |
| --- | --- |
| `capacity_limits` | Nonnegative whole numbers or JSON null for users, contacts, pipelines, automations, flows, API keys, webhook endpoints and storage in MB |
| `monthly_limits` | Nonnegative whole numbers or JSON null for broadcasts, messages, AI requests and API requests |
| `feature_permissions` | Booleans for broadcasts, automations, flows, AI assistant, AI auto-reply, knowledge base, public API, webhooks, contact import/export and advanced reports |
| `commercial_policies` | Whole nonnegative trial and grace days, boolean early renewal/upgrade/downgrade flags, expiry action (`continue`, `read_only`, `suspend`) and support level (`standard`, `priority`, `dedicated`) |

Missing keys are stored as unspecified. The 075 resource reader resolves omitted resource limits to unlimited in memory. A limit of zero is distinct from unlimited (JSON null). Numeric configuration values must be safe JavaScript integers. Omitting a section on edit leaves the stored section unchanged. Sending an empty object clears it. Display feature strings remain independent.

Migration 072's `to_jsonb(plan)` includes these objects on assignment and renewal without changing the RPC. Old terms keep their original JSON, including absent fields. Read term settings from their own snapshot and never fill gaps from the live package. The [SQL regression test](../supabase/ci/package-configuration.sql) runs after 076 and verifies grants, validation, both snapshot paths, stale revisions, duplicate renewals and retirement. **All four sections are informational.** No limits, permissions, trials, grace periods, expiry actions or renewal restrictions are enforced by these fields.

The [create and edit form](../src/app/super-admin/packages/controls.tsx) separates basic information and full-term pricing from the four configuration sections. The client and server share [package detail validation](../src/app/super-admin/packages/model.ts). Switches preserve unspecified values until edited. Reset removes a key, whereas switching off records explicit false.

### 075 · Shared resource limits

[Resource limits](../src/lib/subscriptions/resource-limits.ts) defines the TypeScript names, JSONB mappings, labels, validation and unlimited defaults. [075](../supabase/migrations/075_package_resource_limits.sql) extends the 074 database validator for additional keys without rewriting packages or snapshots. Apply it before deploying the updated editor.

| TypeScript group | Limits |
| --- | --- |
| `capacity` → `capacity_limits` | `maxUsers`, `maxWhatsappNumbers`, `maxContacts`, `maxStorageMB`, `maxPipelines`, `maxActiveAutomations` |
| `monthly` → `monthly_limits` | `messages`, `broadcastRecipients`, `automationExecutions`, `apiRequests`, `aiCredits`, `webhookDeliveries` |

Use `parseResourceLimits` for typed input and `readStoredLimits` for a package or term snapshot. Null means unlimited, zero means disabled and positive safe integers specify allowances. New packages default to unlimited. Missing settings in legacy snapshots resolve to unlimited in memory without changing stored values. The editor retains the original snake_case keys, including `storage_mb`. Total automations, broadcasts and AI requests stay independent of active automations, broadcast recipients and AI credits. These settings do not enforce quotas or change the one-number-per-workspace schema.

### 076 · Package feature registry

The [feature registry](../src/lib/subscriptions/feature-registry.ts) defines `PackageFeature`, `FeaturePermissions`, the editor labels, descriptions, implementation status and source paths. [076](../supabase/migrations/076_package_feature_registry.sql) expands the database allowlist after 075. Keep it synchronized with the registry. The [registry tests](../src/lib/subscriptions/feature-registry.test.ts) check the keys and source paths.

| Permission keys | CRM mapping |
| --- | --- |
| `shared_inbox`, `broadcasts` | Team inbox and broadcast sending |
| `automations`, `flows` | Workflow execution and the conversational chatbot respectively |
| `analytics` | Workspace dashboard and pipeline analytics |
| `ai_assistant`, `ai_auto_reply`, `knowledge_base` | Drafts/playground, automated replies and indexed knowledge |
| `public_api`, `mcp_access` | Scoped REST API and MCP wrapper. Both use the same API credentials. A stored MCP flag cannot identify the originating client. |
| `webhooks` | Outbound event endpoints. The inbound Meta callback is separate. |
| `contact_import`, `broadcast_import`, `broadcast_export` | CSV contacts, audience upload and recipient results download |
| `scheduled_campaigns`, `branding`, `contact_export`, `advanced_reports` | Reserved. A scheduling column and automation cron do not provide scheduled broadcast delivery. No workspace white-label controls, contact CSV export or distinct advanced reports module were found. |

`feature_permissions` accepts only registered keys with boolean values. Omission means unspecified. Preserve explicit false values and legacy keys. The catalog's descriptive `features` array never grants permissions. Assignment and renewal copy the flags through the existing snapshot RPC. Implementation status describes the CRM capability only. **No permission enforcement is active.**

### 077 · Account subscription administration

[Migration 077](../supabase/migrations/077_subscription_admin_events.sql) adds an append-only administrative history keyed by `(account_id, version)`. The `subscription_admin_state` view reads the latest event per account. No events means no manual suspension and version zero. Notes preserve the current state and suspension reason. Reactivation clears the current reason and leaves earlier events intact.

- The [Subscriptions page](../src/app/super-admin/subscriptions/page.tsx) shows **Manually suspended** independently of purchased lifecycle status. A workspace can have valid paid coverage and a manual suspension simultaneously. Reactivation has no effect on an expiry-policy suspension. Assignment, renewal, current package counts and CRM access do not change.
- The page and [server action](../src/app/super-admin/packages/actions.ts) check `isSuperAdmin`. The server supplies the verified operator UUID from the configured identity. PostgreSQL supplies the timestamp. RLS and grants deny anonymous and authenticated clients access to history and the view. Only the service role can call `record_subscription_admin_event` from the app. It has no direct table writes.
- The RPC locks the workspace, excludes the operator's own workspace and rejects stale versions with `P7701`. See the [administration regression checks](../supabase/ci/subscription-admin.sql). The existing `add_subscription_term` RPC and term snapshots are unchanged.
- Ownership transfer and member changes leave records with the original account. The updated `redeem_invitation` preserves accounts with administrative history, including notes without a purchased term. Explicit workspace deletion still cascades to events. The operator UUID remains on surviving events if that login is removed.

### 078 · Explicit workspace trials

[Migration 078](../supabase/migrations/078_workspace_trials.sql) adds `is_trial` to the existing `subscription_terms` timeline. It defaults to false for all historical and ordinary bookings. No automatic signup trial, price-based inference or backfill occurs. A partial unique index permits one trial per `account_id` across packages and ownership changes.

- Only the verified Super Admin [trial action](../src/app/super-admin/packages/actions.ts) calls the service-only `assign_subscription_trial` RPC. It takes the same account lock as `add_subscription_term` and checks workspace ownership, latest booking ID, package availability and revision. A previously used trial, current coverage or future booking blocks assignment. An expired ordinary term alone does not.
- The RPC reads positive whole `commercial_policies.trial_days` from the locked package. It records the entire package snapshot, including its regular price, and sets the exclusive end to today's UTC date plus the configured days. No charge or automatic conversion occurs. A 14-day trial starting 1 January expires at midnight UTC on 15 January.
- An ordinary booking during a trial uses the unchanged renewal RPC and starts on the trial expiry date. The resolver then uses the new booking's snapshot. Without a follow-on booking the trial's saved grace and expiry policy applies. Manual suspension stays independent. Current coverage counts include active trials.
- Existing term retention rules cover trials, including the team invitation guard and cascade on workspace deletion. See [database checks](../supabase/ci/workspace-trials.sql) and [lifecycle tests](../src/lib/subscriptions/lifecycle.test.ts).

### 079 · Subscription activity

[Migration 079](../supabase/migrations/079_subscription_activity.sql) exposes a read-only `subscription_activity` view over the existing terms and administrative events. Each source row contributes one event. The [History dialog](../src/app/super-admin/subscriptions/activity-history.tsx) shows the workspace timeline by creation time, newest first. A prepaid renewal appears when booked. Its coverage dates can be in the future.

- The first ordinary term and the ordinary term following a trial count as assignments. Consecutive ordinary bookings count as renewals, including after a lapse. Explicit trials have their own action. Package names and coverage dates come from the saved booking.
- The two booking RPCs accept a reason via a six-argument overload. The Super Admin forms require it. Five-argument callers retain compatibility. New terms store the server-verified product owner UUID and optional reason in the original insert. Existing terms and snapshots remain untouched. Missing actors, reasons and administrative links stay unknown.
- The existing administrative RPC still appends one row for each suspension, reactivation or note. A before-insert trigger attaches the current or most recently ended term for that account, if any. Scheduled coverage cannot take precedence. The view uses the suspension reason and optional notes for suspension, and the submitted note text for other changes. A standing suspension reason is never repeated as the reason for an unrelated note.
- The view uses invoker privileges. Only the service role has application read access. The guarded Subscriptions page queries the visible account IDs and sends each dialog its own history. Events follow the existing workspace deletion rules. See [activity regression checks](../supabase/ci/subscription-activity.sql).

#### Lifecycle and administration verification

The [lifecycle tests](../src/lib/subscriptions/lifecycle.test.ts) cover unassigned accounts, legacy defaults, explicit trials, grace boundaries, mixed-account rejection and future activation. The [page tests](../src/lib/auth/subscription-pages.test.ts) cover access checks, filtering and display of saved settings. The [action tests](../src/lib/auth/packages.test.ts) cover confirmation, reasons and stale administrative versions.

The isolated migration replay preserved a pre-074 booking through 079. A separate two-session PostgreSQL check held the first renewal open while a second request submitted the same previous term ID. The second session waited for the account lock and returned `P7201` after the first committed. The account had one new term and one renewal event. The original snapshot remained intact.

## Integration boundaries

- [Multi-WABA](multi-waba.md) supports multiple workspaces on one deployment. Phone number IDs are unique. Access tokens are encrypted per configuration. Multiple Meta App secrets require matching the signing app to the account token, cached in `whatsapp_config.app_secret_binding` since 070. `META_APP_ID` remains deployment-wide for image-header template uploads. A WABA or phone number is a routing identifier.
- [Public API](public-api.md) exposes `/api/v1` for key identity, contacts, messaging, conversations, broadcasts and outbound webhooks. Revoked or expired keys fail authentication. The per-key limit of 120 requests per minute is process-local. Outbound webhook delivery is best-effort. Neither mechanism tracks purchased usage or guarantees billing delivery.

## Pending SaaS work and open decisions

The following items describe future work. Payment processing and access enforcement remain undecided. The lifecycle labels above are informational.

| Area | Gap or decision |
| --- | --- |
| Website plans | Publish an explicit safe subset of catalog fields. Decide publication independently of assignment availability. Keep tenant terms and credentials private. |
| Entitlements | Define usage counting, monthly reset boundaries and enforcement per `account_id`. Package settings are stored only. Decide how to enforce the active snapshot across UI, APIs, workers, automations, AI and WhatsApp processing. |
| Lifecycle | Decide default access for new, existing and unassigned accounts, trials, grace periods, suspension, reactivation, cancellations and mid-term changes. Define how renewal and inbound data remain accessible during restrictions. |
| Billing and renewals | Manual terms exist. Checkout, verified payment events, duplicate-event handling, invoices, refunds, automatic renewal, reminders and tenant self-service remain open. |
| Operations | Extend audit history beyond subscription administration, retention on deletion, payment-based revenue reporting and shared rate or quota enforcement across instances. Distinguish booked coverage from collected revenue. |

When changing these areas, verify tenant isolation, owner transfer, membership changes, duplicate renewals, UTC boundaries, snapshot stability and account deletion. Relevant checks live in [auth tests](../src/lib/auth/) and [middleware tests](../src/middleware.test.ts).
