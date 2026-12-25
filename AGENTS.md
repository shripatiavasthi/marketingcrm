# SaaS development

Before planning or changing SaaS functionality, read [docs/SAAS_CONTEXT.md](docs/SAAS_CONTEXT.md). Follow its links to the relevant application code, tests and [Supabase migrations](supabase/migrations/). Check the latest function definitions and grants when migrations supersede earlier behavior.

- Use `account_id` referencing `public.accounts.id` as the tenant identifier. Resolve it from trusted session membership, API key, integration configuration or a verified parent row. Scope service-role operations explicitly.
- Keep product administration separate from workspace roles. Preserve server-side authorization, subscription snapshots and tenant isolation across UI, API and background work.
- When adding account-owned data, review invitation redemption, member removal, ownership transfer and deletion behavior. Check the relevant migration and authorization tests.
- Maintain [docs/SAAS_CONTEXT.md](docs/SAAS_CONTEXT.md) in the same change whenever SaaS architecture, functionality, schema, authorization, subscriptions or pending requirements change. Update migration references and related setup or API docs as needed. Separate implemented behavior from proposals and deployment status. Record no credentials or customer data.
- Verify affected behavior and documentation links before finishing. For documentation-only work, keep application code and database state unchanged.
