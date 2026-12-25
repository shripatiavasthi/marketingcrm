# Database relationships

[Open the nine diagrams as a PDF](database.pdf)

The nine original diagrams and PDF cover **37 public tables and 91 foreign keys** defined by [Supabase migrations 001–070](../supabase/migrations/). Supabase Auth manages the `users` table in the `auth` schema. To find `auth.users`, select the `auth` schema in your database browser and open `users`. The CRM stores profile details separately in `public.profiles`, where `user_id` references `auth.users.id`.

The [subscription diagram](#packages-and-subscription-terms) adds the three tables and four foreign keys introduced after 070. The schema through 079 has 40 public tables and 95 foreign keys.

## Reading the diagrams

Each view shows the primary key (PK) and every outgoing foreign key (FK) of the tables in that section. Repeated parents show only their primary key. Each line runs from a parent to a child and names the FK on the child. All keys shown are UUIDs.

- **||** means exactly one. **o|** means zero or one. **o{** means zero or many. Dashed lines mean the FK is separate from the child’s primary key. The solid line identifies a presence row by its user.
- Each table below a diagram lists the child column and its target. **Nullable** means a row may have no parent on that link.
- **CASCADE** deletes dependent rows. **SET NULL** clears the reference. **RESTRICT** blocks deletion while referenced. **NO ACTION** checks that the constraint still holds at the end of the statement for these constraints.

Use `account_id` to scope workspace data. For a table without that column, follow its parent, such as `messages → conversations → accounts`. A user ID alone does not establish the workspace. Fields such as `messages.sender_id` and `conversations.assigned_agent_id` have no declared FK.

**Deletion example.** Deleting a contact cascades to its conversations and messages. [Migration 004](../supabase/migrations/004_contact_delete_set_null.sql) clears the contact reference on deals and broadcast recipients. A deal that also references the conversation can still block the deletion through `deals.conversation_id`.

- [Accounts and membership](#accounts-and-membership)
- [Contacts and segmentation](#contacts-and-segmentation)
- [Inbox and notifications](#inbox-and-notifications)
- [Sales pipeline](#sales-pipeline)
- [WhatsApp and broadcasts](#whatsapp-and-broadcasts)
- [Automations](#automations)
- [Conversation flows](#conversation-flows)
- [AI and knowledge](#ai-and-knowledge)
- [API access and webhooks](#api-access-and-webhooks)
- [Packages and subscription terms](#packages-and-subscription-terms)

## Accounts and membership

An account has one owner. A user can own at most one account and has at most one profile. The profile records membership. Presence uses the login ID itself as its primary key. An invitation can retain its history after either referenced user is deleted.

```mermaid
erDiagram
    direction TB
    "auth.users" {
        uuid id PK
    }
    accounts {
        uuid id PK
        uuid owner_user_id FK
    }
    profiles {
        uuid id PK
        uuid user_id FK
        uuid account_id FK
    }
    account_invitations {
        uuid id PK
        uuid account_id FK
        uuid created_by_user_id FK
        uuid accepted_by_user_id FK
    }
    member_presence {
        uuid user_id PK, FK
        uuid account_id PK, FK
    }
    "auth.users" ||..o| accounts : owner_user_id
    "auth.users" ||..o| profiles : user_id
    accounts ||..o{ profiles : account_id
    accounts ||..o{ account_invitations : account_id
    "auth.users" |o..o{ account_invitations : created_by_user_id
    "auth.users" |o..o{ account_invitations : accepted_by_user_id
    "auth.users" ||--o| member_presence : user_id
    accounts ||--o{ member_presence : account_id
```

| Child column | References | Nullable | On parent delete |
| --- | --- | --- | --- |
| `accounts.owner_user_id` | `auth.users.id` | No | RESTRICT |
| `profiles.user_id` | `auth.users.id` | No | CASCADE |
| `profiles.account_id` | `accounts.id` | No | CASCADE |
| `account_invitations.account_id` | `accounts.id` | No | CASCADE |
| `account_invitations.created_by_user_id` | `auth.users.id` | Yes | SET NULL |
| `account_invitations.accepted_by_user_id` | `auth.users.id` | Yes | SET NULL |
| `member_presence.user_id` | `auth.users.id` | No | CASCADE |
| `member_presence.account_id` | `accounts.id` | No | CASCADE |

## Contacts and segmentation

A contact can have many tags, and a tag can apply to many contacts. Each pair occurs once in `contact_tags`. The same pattern gives each contact one value per custom field. Both junction tables use their own UUID as the primary key.

```mermaid
erDiagram
    direction TB
    accounts {
        uuid id PK
    }
    "auth.users" {
        uuid id PK
    }
    contacts {
        uuid id PK
        uuid user_id FK
        uuid account_id FK
    }
    tags {
        uuid id PK
        uuid user_id FK
        uuid account_id FK
    }
    contact_tags {
        uuid id PK
        uuid contact_id FK
        uuid tag_id FK
    }
    custom_fields {
        uuid id PK
        uuid user_id FK
        uuid account_id FK
    }
    contact_custom_values {
        uuid id PK
        uuid contact_id FK
        uuid custom_field_id FK
    }
    contact_notes {
        uuid id PK
        uuid contact_id FK
        uuid user_id FK
        uuid account_id FK
    }
    "auth.users" ||..o{ contacts : user_id
    accounts ||..o{ contacts : account_id
    "auth.users" ||..o{ tags : user_id
    accounts ||..o{ tags : account_id
    contacts ||..o{ contact_tags : contact_id
    tags ||..o{ contact_tags : tag_id
    "auth.users" ||..o{ custom_fields : user_id
    accounts ||..o{ custom_fields : account_id
    contacts ||..o{ contact_custom_values : contact_id
    custom_fields ||..o{ contact_custom_values : custom_field_id
    contacts ||..o{ contact_notes : contact_id
    "auth.users" ||..o{ contact_notes : user_id
    accounts ||..o{ contact_notes : account_id
```

| Child column | References | Nullable | On parent delete |
| --- | --- | --- | --- |
| `contacts.user_id` | `auth.users.id` | No | CASCADE |
| `contacts.account_id` | `accounts.id` | No | CASCADE |
| `tags.user_id` | `auth.users.id` | No | CASCADE |
| `tags.account_id` | `accounts.id` | No | CASCADE |
| `contact_tags.contact_id` | `contacts.id` | No | CASCADE |
| `contact_tags.tag_id` | `tags.id` | No | CASCADE |
| `custom_fields.user_id` | `auth.users.id` | No | CASCADE |
| `custom_fields.account_id` | `accounts.id` | No | CASCADE |
| `contact_custom_values.contact_id` | `contacts.id` | No | CASCADE |
| `contact_custom_values.custom_field_id` | `custom_fields.id` | No | CASCADE |
| `contact_notes.contact_id` | `contacts.id` | No | CASCADE |
| `contact_notes.user_id` | `auth.users.id` | No | CASCADE |
| `contact_notes.account_id` | `accounts.id` | No | CASCADE |

## Inbox and notifications

To load a chat, find the conversation by `(account_id, contact_id)`, a unique pair since migration 036. Join `messages.conversation_id` to `conversations.id`. Replies point back to another message. Reactions store both the message and conversation IDs. A notification distinguishes its recipient from the optional actor.

```mermaid
erDiagram
    direction TB
    accounts {
        uuid id PK
    }
    "auth.users" {
        uuid id PK
    }
    contacts {
        uuid id PK
    }
    conversations {
        uuid id PK
        uuid user_id FK
        uuid contact_id FK
        uuid account_id FK
    }
    messages {
        uuid id PK
        uuid conversation_id FK
        uuid reply_to_message_id FK
    }
    message_reactions {
        uuid id PK
        uuid message_id FK
        uuid conversation_id FK
    }
    notifications {
        uuid id PK
        uuid account_id FK
        uuid user_id FK
        uuid conversation_id FK
        uuid contact_id FK
        uuid actor_user_id FK
    }
    "auth.users" ||..o{ conversations : user_id
    contacts ||..o{ conversations : contact_id
    accounts ||..o{ conversations : account_id
    conversations ||..o{ messages : conversation_id
    messages |o..o{ messages : reply_to_message_id
    messages ||..o{ message_reactions : message_id
    conversations ||..o{ message_reactions : conversation_id
    accounts ||..o{ notifications : account_id
    "auth.users" ||..o{ notifications : user_id
    conversations |o..o{ notifications : conversation_id
    contacts |o..o{ notifications : contact_id
    "auth.users" |o..o{ notifications : actor_user_id
```

| Child column | References | Nullable | On parent delete |
| --- | --- | --- | --- |
| `conversations.user_id` | `auth.users.id` | No | CASCADE |
| `conversations.contact_id` | `contacts.id` | No | CASCADE |
| `conversations.account_id` | `accounts.id` | No | CASCADE |
| `messages.conversation_id` | `conversations.id` | No | CASCADE |
| `messages.reply_to_message_id` | `messages.id` | Yes | SET NULL |
| `message_reactions.message_id` | `messages.id` | No | CASCADE |
| `message_reactions.conversation_id` | `conversations.id` | No | CASCADE |
| `notifications.account_id` | `accounts.id` | No | CASCADE |
| `notifications.user_id` | `auth.users.id` | No | CASCADE |
| `notifications.conversation_id` | `conversations.id` | Yes | CASCADE |
| `notifications.contact_id` | `contacts.id` | Yes | SET NULL |
| `notifications.actor_user_id` | `auth.users.id` | Yes | SET NULL |

## Sales pipeline

A deal points to both a pipeline and a stage. [Migration 068](../supabase/migrations/068_deals_same_account_pipeline.sql) adds a trigger to check that the stage belongs to that pipeline in the same account. Join `deals.assigned_to` to `profiles.id`, then use `profiles.user_id` to find the login.

```mermaid
erDiagram
    direction TB
    accounts {
        uuid id PK
    }
    "auth.users" {
        uuid id PK
    }
    contacts {
        uuid id PK
    }
    conversations {
        uuid id PK
    }
    profiles {
        uuid id PK
    }
    pipelines {
        uuid id PK
        uuid user_id FK
        uuid account_id FK
    }
    pipeline_stages {
        uuid id PK
        uuid pipeline_id FK
    }
    deals {
        uuid id PK
        uuid user_id FK
        uuid pipeline_id FK
        uuid stage_id FK
        uuid contact_id FK
        uuid conversation_id FK
        uuid assigned_to FK
        uuid account_id FK
    }
    "auth.users" ||..o{ pipelines : user_id
    accounts ||..o{ pipelines : account_id
    pipelines ||..o{ pipeline_stages : pipeline_id
    "auth.users" ||..o{ deals : user_id
    pipelines ||..o{ deals : pipeline_id
    pipeline_stages ||..o{ deals : stage_id
    contacts |o..o{ deals : contact_id
    conversations |o..o{ deals : conversation_id
    profiles |o..o{ deals : assigned_to
    accounts ||..o{ deals : account_id
```

| Child column | References | Nullable | On parent delete |
| --- | --- | --- | --- |
| `pipelines.user_id` | `auth.users.id` | No | CASCADE |
| `pipelines.account_id` | `accounts.id` | No | CASCADE |
| `pipeline_stages.pipeline_id` | `pipelines.id` | No | CASCADE |
| `deals.user_id` | `auth.users.id` | No | CASCADE |
| `deals.pipeline_id` | `pipelines.id` | No | CASCADE |
| `deals.stage_id` | `pipeline_stages.id` | No | NO ACTION |
| `deals.contact_id` | `contacts.id` | Yes | SET NULL |
| `deals.conversation_id` | `conversations.id` | Yes | NO ACTION |
| `deals.assigned_to` | `profiles.id` | Yes | SET NULL |
| `deals.account_id` | `accounts.id` | No | CASCADE |

## WhatsApp and broadcasts

An account can have one WhatsApp configuration. Each recipient belongs to a broadcast and can survive contact deletion. Broadcasts store template names and languages. Pending delivery updates use a WhatsApp message identifier (`wamid`). Neither lookup has a foreign key to a template or message.

```mermaid
erDiagram
    direction TB
    accounts {
        uuid id PK
    }
    "auth.users" {
        uuid id PK
    }
    contacts {
        uuid id PK
    }
    whatsapp_config {
        uuid id PK
        uuid user_id FK
        uuid account_id FK
    }
    message_templates {
        uuid id PK
        uuid user_id FK
        uuid account_id FK
    }
    quick_replies {
        uuid id PK
        uuid account_id FK
        uuid user_id FK
    }
    broadcasts {
        uuid id PK
        uuid user_id FK
        uuid account_id FK
    }
    broadcast_recipients {
        uuid id PK
        uuid broadcast_id FK
        uuid contact_id FK
    }
    pending_message_statuses {
        uuid id PK
        uuid account_id FK
    }
    "auth.users" ||..o{ whatsapp_config : user_id
    accounts ||..o| whatsapp_config : account_id
    "auth.users" ||..o{ message_templates : user_id
    accounts ||..o{ message_templates : account_id
    accounts ||..o{ quick_replies : account_id
    "auth.users" ||..o{ quick_replies : user_id
    "auth.users" ||..o{ broadcasts : user_id
    accounts ||..o{ broadcasts : account_id
    broadcasts ||..o{ broadcast_recipients : broadcast_id
    contacts |o..o{ broadcast_recipients : contact_id
    accounts ||..o{ pending_message_statuses : account_id
```

| Child column | References | Nullable | On parent delete |
| --- | --- | --- | --- |
| `whatsapp_config.user_id` | `auth.users.id` | No | CASCADE |
| `whatsapp_config.account_id` | `accounts.id` | No | CASCADE |
| `message_templates.user_id` | `auth.users.id` | No | CASCADE |
| `message_templates.account_id` | `accounts.id` | No | CASCADE |
| `quick_replies.account_id` | `accounts.id` | No | CASCADE |
| `quick_replies.user_id` | `auth.users.id` | No | CASCADE |
| `broadcasts.user_id` | `auth.users.id` | No | CASCADE |
| `broadcasts.account_id` | `accounts.id` | No | CASCADE |
| `broadcast_recipients.broadcast_id` | `broadcasts.id` | No | CASCADE |
| `broadcast_recipients.contact_id` | `contacts.id` | Yes | SET NULL |
| `pending_message_statuses.account_id` | `accounts.id` | No | CASCADE |

## Automations

Steps form a tree through `parent_step_id`. Deleting a parent step cascades to its child steps and clears the step reference on pending executions. Deleting a log removes pending executions linked to it.

```mermaid
erDiagram
    direction TB
    accounts {
        uuid id PK
    }
    "auth.users" {
        uuid id PK
    }
    contacts {
        uuid id PK
    }
    automations {
        uuid id PK
        uuid user_id FK
        uuid account_id FK
    }
    automation_steps {
        uuid id PK
        uuid automation_id FK
        uuid parent_step_id FK
    }
    automation_logs {
        uuid id PK
        uuid automation_id FK
        uuid user_id FK
        uuid contact_id FK
        uuid account_id FK
    }
    automation_pending_executions {
        uuid id PK
        uuid automation_id FK
        uuid user_id FK
        uuid contact_id FK
        uuid log_id FK
        uuid parent_step_id FK
        uuid account_id FK
    }
    "auth.users" ||..o{ automations : user_id
    accounts ||..o{ automations : account_id
    automations ||..o{ automation_steps : automation_id
    automation_steps |o..o{ automation_steps : parent_step_id
    automations ||..o{ automation_logs : automation_id
    "auth.users" ||..o{ automation_logs : user_id
    contacts |o..o{ automation_logs : contact_id
    accounts ||..o{ automation_logs : account_id
    automations ||..o{ automation_pending_executions : automation_id
    "auth.users" ||..o{ automation_pending_executions : user_id
    contacts |o..o{ automation_pending_executions : contact_id
    automation_logs |o..o{ automation_pending_executions : log_id
    automation_steps |o..o{ automation_pending_executions : parent_step_id
    accounts ||..o{ automation_pending_executions : account_id
```

| Child column | References | Nullable | On parent delete |
| --- | --- | --- | --- |
| `automations.user_id` | `auth.users.id` | No | CASCADE |
| `automations.account_id` | `accounts.id` | No | CASCADE |
| `automation_steps.automation_id` | `automations.id` | No | CASCADE |
| `automation_steps.parent_step_id` | `automation_steps.id` | Yes | CASCADE |
| `automation_logs.automation_id` | `automations.id` | No | CASCADE |
| `automation_logs.user_id` | `auth.users.id` | No | CASCADE |
| `automation_logs.contact_id` | `contacts.id` | Yes | SET NULL |
| `automation_logs.account_id` | `accounts.id` | No | CASCADE |
| `automation_pending_executions.automation_id` | `automations.id` | No | CASCADE |
| `automation_pending_executions.user_id` | `auth.users.id` | No | CASCADE |
| `automation_pending_executions.contact_id` | `contacts.id` | Yes | SET NULL |
| `automation_pending_executions.log_id` | `automation_logs.id` | Yes | CASCADE |
| `automation_pending_executions.parent_step_id` | `automation_steps.id` | Yes | SET NULL |
| `automation_pending_executions.account_id` | `accounts.id` | No | CASCADE |

## Conversation flows

A flow defines nodes. A run records one execution and its events. Follow `last_prompt_message_id` to the last prompt. To resolve a current node, match both `flow_id` and `current_node_key` against the unique pair `(flow_id, node_key)`. This lookup is implemented outside the foreign keys.

```mermaid
erDiagram
    direction TB
    accounts {
        uuid id PK
    }
    "auth.users" {
        uuid id PK
    }
    contacts {
        uuid id PK
    }
    conversations {
        uuid id PK
    }
    messages {
        uuid id PK
    }
    flows {
        uuid id PK
        uuid user_id FK
        uuid account_id FK
    }
    flow_nodes {
        uuid id PK
        uuid flow_id FK
    }
    flow_runs {
        uuid id PK
        uuid flow_id FK
        uuid user_id FK
        uuid contact_id FK
        uuid conversation_id FK
        uuid last_prompt_message_id FK
        uuid account_id FK
    }
    flow_run_events {
        uuid id PK
        uuid flow_run_id FK
    }
    "auth.users" ||..o{ flows : user_id
    accounts ||..o{ flows : account_id
    flows ||..o{ flow_nodes : flow_id
    flows ||..o{ flow_runs : flow_id
    "auth.users" ||..o{ flow_runs : user_id
    contacts |o..o{ flow_runs : contact_id
    conversations |o..o{ flow_runs : conversation_id
    messages |o..o{ flow_runs : last_prompt_message_id
    accounts ||..o{ flow_runs : account_id
    flow_runs ||..o{ flow_run_events : flow_run_id
```

| Child column | References | Nullable | On parent delete |
| --- | --- | --- | --- |
| `flows.user_id` | `auth.users.id` | No | CASCADE |
| `flows.account_id` | `accounts.id` | No | CASCADE |
| `flow_nodes.flow_id` | `flows.id` | No | CASCADE |
| `flow_runs.flow_id` | `flows.id` | No | CASCADE |
| `flow_runs.user_id` | `auth.users.id` | No | CASCADE |
| `flow_runs.contact_id` | `contacts.id` | Yes | SET NULL |
| `flow_runs.conversation_id` | `conversations.id` | Yes | SET NULL |
| `flow_runs.last_prompt_message_id` | `messages.id` | Yes | SET NULL |
| `flow_runs.account_id` | `accounts.id` | No | CASCADE |
| `flow_run_events.flow_run_id` | `flow_runs.id` | No | CASCADE |

## AI and knowledge

Each account can have one AI configuration. Knowledge chunks belong to a document and carry their own account ID. Deleting a document removes its chunks. Deleting a conversation leaves the AI usage record with a null conversation ID.

```mermaid
erDiagram
    direction TB
    accounts {
        uuid id PK
    }
    "auth.users" {
        uuid id PK
    }
    conversations {
        uuid id PK
    }
    ai_configs {
        uuid id PK
        uuid account_id FK
        uuid created_by FK
        uuid handoff_agent_id FK
    }
    ai_knowledge_documents {
        uuid id PK
        uuid account_id FK
        uuid created_by FK
    }
    ai_knowledge_chunks {
        uuid id PK
        uuid document_id FK
        uuid account_id FK
    }
    ai_usage_log {
        uuid id PK
        uuid account_id FK
        uuid conversation_id FK
    }
    accounts ||..o| ai_configs : account_id
    "auth.users" |o..o{ ai_configs : created_by
    "auth.users" |o..o{ ai_configs : handoff_agent_id
    accounts ||..o{ ai_knowledge_documents : account_id
    "auth.users" |o..o{ ai_knowledge_documents : created_by
    ai_knowledge_documents ||..o{ ai_knowledge_chunks : document_id
    accounts ||..o{ ai_knowledge_chunks : account_id
    accounts ||..o{ ai_usage_log : account_id
    conversations |o..o{ ai_usage_log : conversation_id
```

| Child column | References | Nullable | On parent delete |
| --- | --- | --- | --- |
| `ai_configs.account_id` | `accounts.id` | No | CASCADE |
| `ai_configs.created_by` | `auth.users.id` | Yes | SET NULL |
| `ai_configs.handoff_agent_id` | `auth.users.id` | Yes | SET NULL |
| `ai_knowledge_documents.account_id` | `accounts.id` | No | CASCADE |
| `ai_knowledge_documents.created_by` | `auth.users.id` | Yes | SET NULL |
| `ai_knowledge_chunks.document_id` | `ai_knowledge_documents.id` | No | CASCADE |
| `ai_knowledge_chunks.account_id` | `accounts.id` | No | CASCADE |
| `ai_usage_log.account_id` | `accounts.id` | No | CASCADE |
| `ai_usage_log.conversation_id` | `conversations.id` | Yes | SET NULL |

## API access and webhooks

Both resources belong to an account. Deleting the creator clears the attribution while deleting the account removes the resources.

```mermaid
erDiagram
    direction TB
    accounts {
        uuid id PK
    }
    "auth.users" {
        uuid id PK
    }
    api_keys {
        uuid id PK
        uuid account_id FK
        uuid created_by FK
    }
    webhook_endpoints {
        uuid id PK
        uuid account_id FK
        uuid created_by FK
    }
    accounts ||..o{ api_keys : account_id
    "auth.users" |o..o{ api_keys : created_by
    accounts ||..o{ webhook_endpoints : account_id
    "auth.users" |o..o{ webhook_endpoints : created_by
```

| Child column | References | Nullable | On parent delete |
| --- | --- | --- | --- |
| `api_keys.account_id` | `accounts.id` | No | CASCADE |
| `api_keys.created_by` | `auth.users.id` | Yes | SET NULL |
| `webhook_endpoints.account_id` | `accounts.id` | No | CASCADE |
| `webhook_endpoints.created_by` | `auth.users.id` | Yes | SET NULL |

## Packages and subscription terms

```mermaid
erDiagram
    accounts ||..o{ subscription_terms : account_id
    accounts ||--o{ subscription_admin_events : account_id
    subscription_terms |o..o{ subscription_admin_events : subscription_term_id
    subscription_admin_events {
        uuid account_id PK, FK
        int version PK
        uuid subscription_term_id FK
        uuid actor_id
        text action
        boolean suspended
        timestamptz created_at
    }
    subscription_packages ||..o{ subscription_terms : package_id
    accounts {
        uuid id PK
    }
    subscription_packages {
        uuid id PK
        uuid revision
        boolean available
    }
    subscription_terms {
        uuid id PK
        uuid account_id FK
        uuid package_id FK
        date starts_on
        date expires_on
        boolean is_trial
        uuid actor_id
        text reason
        jsonb snapshot
    }
```

| Child column | Parent | On delete |
| --- | --- | --- |
| `subscription_terms.account_id` | `accounts.id` | CASCADE |
| `subscription_admin_events.account_id` | `accounts.id` | CASCADE |
| `subscription_admin_events.subscription_term_id` (nullable) | `subscription_terms.id` | NO ACTION |
| `subscription_terms.package_id` | `subscription_packages.id` | NO ACTION |

[071](../supabase/migrations/071_super_admin_profiles.sql) adds privileged profile functions and Auth triggers. [072](../supabase/migrations/072_subscription_packages.sql) adds a global catalog and workspace terms. The catalog key for duplicate detection is lowercase name, calendar months and currency. Full-term prices use `numeric(12,2)`. Monthly equivalents are calculated for display.

The server checks Super Admin identity before using the service role. RLS and grants exclude anonymous and authenticated clients. The service role can select, insert and update offers. It can read terms and append them via `add_subscription_term`. The RPC locks the account, checks the latest term and available offer revision, then saves the full package row as JSONB. Concurrent renewals using the same previous term ID serialize on that lock. After the first commits, the second receives `P7201`. A stale or retired offer returns `P7202`. Coverage starts on the later of today in UTC and the last expiry. The expiry date is exclusive. Use the RPC to avoid overlapping bookings.

Retiring or editing a package leaves existing bookings intact. [073](../supabase/migrations/073_preserve_subscriptions_on_join.sql) prevents invitation redemption from discarding an account with any subscription history. Deleting the account itself still cascades to its terms and administrative events.

| Migration | Catalog change |
| --- | --- |
| [074](../supabase/migrations/074_package_configuration.sql) | Adds validated JSONB objects for `capacity_limits`, `monthly_limits`, `feature_permissions` and `commercial_policies`. Each defaults to `{}`. |
| [075](../supabase/migrations/075_package_resource_limits.sql) | Extends the validator with additional capacity and monthly usage keys. |
| [076](../supabase/migrations/076_package_feature_registry.sql) | Extends the boolean permission allowlist while retaining legacy keys. |

Existing terms keep their original snapshots. Missing resource limits resolve to unlimited when read. JSON null explicitly records unlimited and zero records disabled. Missing permissions remain unspecified. See the [configuration reference](SAAS_CONTEXT.md#074--package-configuration) and [SQL regression checks](../supabase/ci/package-configuration.sql). These values do not enforce access or collect payments.

[077](../supabase/migrations/077_subscription_admin_events.sql) records suspension, reactivation and notes separately from purchased terms. Each event retains its operator UUID, database timestamp and resulting state. The operator UUID is verified on write and has no cascading Auth reference. The service role reads the latest version through `subscription_admin_state` and appends through `record_subscription_admin_event`. The RPC locks the account and compares the expected version. Invitation redemption now protects administrative history as well as terms.

[078](../supabase/migrations/078_workspace_trials.sql) adds `subscription_terms.is_trial` with default false. A unique index on `account_id` applies only to trials. The service-only `assign_subscription_trial` RPC locks the same workspace as the ordinary booking RPC, requires no existing trial or unexpired booking, and snapshots the available package. The exclusive end date uses the configured number of UTC days. Ordinary bookings retain their calendar-month calculation. See [workspace trials](SAAS_CONTEXT.md#078--explicit-workspace-trials).

[079](../supabase/migrations/079_subscription_activity.sql) adds nullable actor and reason fields to bookings and a nullable term reference to administrative events. A trigger resolves that reference within the same account when an event is inserted. The read-only `subscription_activity` view combines both sources without storing another copy. The service role reads this view through the guarded Super Admin Subscriptions list and account detail pages. [Activity history](SAAS_CONTEXT.md#079--subscription-activity) describes classification and compatibility.


The booking RPCs retain their five-argument signatures and accept a sixth argument for the reason. The server supplies the authenticated product owner ID. Administrative events use a separate account version and reject stale writes with `P7701`. The [migration checks](../supabase/ci/) cover [bookings and snapshots](../supabase/ci/package-configuration.sql), [administrative state](../supabase/ci/subscription-admin.sql), [trials](../supabase/ci/workspace-trials.sql) and [activity history](../supabase/ci/subscription-activity.sql).
