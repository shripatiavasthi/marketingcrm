# Super admin setup

Use a dedicated Supabase project for this CRM. The product owner signs in at `/login` and lands at `/super-admin`. This account only manages the product. CRM pages and team invitation links return to the product dashboard. CRM API requests from this session receive HTTP 403. Regular workspace admins stay on the CRM dashboard. The dashboard counts every other workspace, including self-signups and invitations, regardless of billing status. A workspace counts as active when a current member checked in during the last seven days. Subusers are current members other than the owner. Pending invitations exclude accepted and expired team links. Reload for updated numbers. Treat this login as privileged. It can change sign-in credentials across all workspaces.

1. Apply the CRM migrations in order through `079_subscription_activity.sql` for the complete console. Profile administration requires migration 071. The signup trigger creates an account and owner profile for each new user.
2. In Supabase Authentication, create your own user with a strong password and confirm the email. Copy the user's UUID from Users. Use a dedicated identity with no teammates, open invitations or assigned deals.
3. In your private environment file, set SUPER_ADMIN_USER_ID to that UUID and SUPABASE_SERVICE_ROLE_KEY to the server-only service role key. The app expects NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY for the public client. Use the publishable key as the latter value. Restart the app after changes. Leave the admin UUID blank to disable the feature.
4. For a new product owner, run `scripts/detach-product-owner.sql` as the database administrator in a transaction. Start with `BEGIN;` and `SET LOCAL wacrm.product_owner_id = '<UUID>';` using the same UUID as the environment variable. Run the script in that session and commit. This archives the signup profile in a private schema so Supabase membership checks deny CRM access. The login, workspace and CRM records remain intact. Removing the environment variable alone does not restore membership.
5. Set the Supabase Auth Site URL and `NEXT_PUBLIC_SITE_URL` to the same public CRM origin without a trailing slash. Allow that origin in Supabase Auth Redirect URLs. CRM invitations use the configured origin, then the Vercel production domain, then the Supabase default. Invitations sent directly from Supabase use its Site URL. For local development use http://localhost:3000. In the **Invite user** email template, use this link so the CRM callback verifies the invitation and opens the password form.

   ```html
   <a href="{{ if .RedirectTo }}{{ .RedirectTo }}{{ else }}{{ .SiteURL }}{{ end }}/auth/callback?token_hash={{ .TokenHash }}&amp;type=invite&amp;next=/reset-password">Set your CRM password</a>
   ```

6. Configure email delivery for your recipients. Sign in as the selected admin, open the standalone super admin console and invite a new address. Open the email in a separate browser session, set a password and verify that the new user can sign in and cannot open `/super-admin`.

Public registration remains available if enabled in Supabase. For invitation-only access, turn off public signups in Supabase Auth. This also affects new users registering via existing workspace invitation links. Use Settings → Members to add an existing user to a shared workspace.

## Manage profiles

**Dashboard** is read-only and shows workspace totals and activity. In **Users** (`/super-admin/users`), select **Add admin or member** to create a confirmed login with a password. Choose **New workspace** to create an owner, or select an existing workspace and assign Admin, Agent or Viewer. No invitation is sent. Share the password through a secure channel. **Invite admin** remains available for email onboarding.

Open **Users** to search by name, sign-in email, workspace or role. Use the pencil to change a name or member role, the envelope to replace a login email, and the key to set a password. Email changes take effect immediately. Setting a password also confirms pending accounts. Existing passwords cannot be viewed.

To delete a login, select the trash icon and type its sign-in email. Deleting a member retains shared CRM records and reassigns authorship to the workspace owner. Deleting an owner permanently removes their workspace and its CRM data. Transfer ownership or remove other members first. Accounts that own Storage files require file cleanup or transfer before deletion. The super admin cannot delete their own account here.

## Packages and renewals

The [package tables and validation rules](database.md#packages-and-subscription-terms) require migrations 072 through 076. Apply [077](../supabase/migrations/077_subscription_admin_events.sql), [078](../supabase/migrations/078_workspace_trials.sql) and [079](../supabase/migrations/079_subscription_activity.sql) before deploying Packages and Subscriptions. Open **Packages → Create package** to enter a name, optional description, full-term price, currency, duration in calendar months and one feature per line. Clear **Available for assignment and renewal** to retire an offer. Existing terms keep their original details.

The create and edit forms open **Basic Information** and **Pricing and Duration** first. Expand **Capacity Limits**, **Monthly Usage Limits**, **Feature Permissions** and **Commercial Policies** to configure the rest. Saving with invalid entries opens the first affected section and focuses the field. New resource limits default to **Unlimited**. Enter zero for disabled or a positive whole number for a finite allowance. Blank means unspecified. Missing resource limits resolve to unlimited when read. These settings are recorded only. For example, disabling early renewal here still allows an operator to renew. See [package configuration](SAAS_CONTEXT.md#074--package-configuration) for supported values.

Under **Feature Permissions**, switch a capability on for Allowed or off for Disabled. Use **Reset** to restore Unspecified. Reserved entries describe capabilities that do not yet have a complete implementation. These settings do not change access. The **Included features** list is customer-facing copy and stays independent of permissions.

Search by name, description or included feature and filter by availability and duration. Each card shows the full-term price and a rounded monthly equivalent for comparison. Active subscriptions count workspaces covered today in UTC, including those on retired offers. Scheduled renewals count once they start.

**Preview** shows the current catalog settings. **Duplicate** opens a prefilled editor with a suggested new name and the same availability. Saving creates a separate offer without copying subscriptions. **Saved settings** and **Renewal settings** on the subscription show the values booked for that term. Terms created before migration 074 retain their original details without the new settings.

## Workspace subscriptions

Open **Subscriptions** in the sidebar or **View subscriptions** from Packages. Use **Manage packages** to return to the catalog. The dedicated route is `/super-admin/subscriptions`. Existing workspace searches bookmarked under Packages redirect here.

Select a summary card to see that group across all workspaces. Active subscriptions excludes trials. Expiring soon includes current trials and regular terms. Suspended includes manual suspensions and expired terms with a suspension policy. A manually suspended workspace can still have an active subscription.

Search by workspace, owner email, package or status. Choose a status, renewal filter, current package and sort order, then select **Apply**. Pagination preserves the search and filters. **Reset** returns to the full list. Days left counts UTC days to the current term’s exclusive expiry. Scheduled renewals show their own saved dates and settings.

Use **Assign package** to start coverage or convert a trial. **Renew subscription** books the same package as the last ordinary term. **Schedule different package** selects another available package after the last booked term, including prepaid renewals. Review the start date, enter a reason and confirm before submitting. An early renewal starts when the last booked term expires. A renewal after a lapse starts today. At midnight UTC on the expiry date, a scheduled term takes over with its own saved settings. Without a renewal, the expiry date is the first uncovered day and the first day of any configured grace period. Refresh the page to update statuses. Search for **Expiring soon** to find current terms with 1–30 days left, including those with a **Scheduled renewal**. Both indicators can appear together.

The [subscription status](SAAS_CONTEXT.md#subscription-lifecycle) shows Trial only for explicit trial bookings. Ordinary assignments start Active even when the package is free. Grace days start on the expiry date. After grace, an expiry action of Suspend displays **Suspended**. Other expired terms display **Expired**. Missing policies default to zero trial and grace days, Continue on expiry, standard support, and allowed early renewal, upgrade and downgrade. These settings do not restrict CRM access or plan changes.

If another operator saves a renewal first, refresh and check **History** and **Scheduled renewals** before submitting again. The server rejects the stale request. A refresh can close an outdated editor. A retired package remains visible under **Unavailable**. To offer it again, edit it and check **Available for assignment and renewal**. Retiring an offer preserves current and scheduled terms.

The catalog is private. Prices and features describe the offer. This screen records terms without collecting payments, publishing offers, sending notices, enforcing feature limits or disabling CRM access.

Select **Details** beside a workspace to review its current subscription, purchased limits, feature permissions and commercial policies. Expand **Saved settings** under scheduled renewals or historical terms to inspect the configuration booked for that period. The same page shows activity history and administrative notes.

If Subscriptions shows **Read-only view**, check the database migrations for the project configured by `NEXT_PUBLIC_SUPABASE_URL`. For a database through 074, apply 075 through 079 in order. Refresh after the Supabase schema cache reloads. Existing coverage remains visible during the upgrade.

## Administrative subscription controls

From **Subscriptions**, select **Manage** next to the workspace. Choose **Add note** to record an internal note without changing suspension. Choose **Suspend** to enter a required reason of up to 500 characters, or **Reactivate** to clear an existing manual suspension. Suspension accepts optional notes and reactivation requires a reason, each up to 2,000 characters. Confirm suspensions and reactivations before saving. **History** shows the operator UUID and UTC time for every saved action. Refresh and review the latest entry if another change was saved first.

Search for **Manually suspended** to find these accounts. The label persists across renewals. Reactivating clears only the manual suspension. Purchased coverage can still be expired or suspended by its expiry policy. These controls do not block CRM access, change dates or collect payments. A note or suspension creates workspace history that prevents a team invitation from discarding that workspace.

## Workspace trials

1. In **Packages**, set **Commercial Policies → Trial days** to a positive whole number and make the package available. A missing or zero duration disables trial assignment for that package.
2. Under **Subscriptions**, choose **Start trial**, select the package, enter a reason and confirm. The button appears when an eligible package exists and the workspace has an owner, no previous trial and no current or scheduled coverage. An expired ordinary term does not prevent a first trial.
3. Review the saved start and exclusive expiry dates in UTC. To convert a trial to the same package, choose **Assign package**. For another package, choose **Schedule different package** while the trial is current. During a trial this schedules ordinary coverage from the trial expiry date. No automatic conversion or payment takes place.

Each workspace can use one trial across all packages. Search for **Trial used** to find past trials. Existing accounts receive no automatic trial. Editing or retiring the offer leaves the trial history intact.

## Subscription activity

In **Subscriptions**, select **History** next to the workspace. Only Super Admin can view this timeline. It combines package assignments, renewals, trials, suspensions, reactivations and internal notes. The newest entry appears first. Use the UTC event time to identify when a booking was made and its coverage dates to see when it applies.

When starting a trial, assigning a package, scheduling a different package or renewing, enter a reason of up to 500 characters. History includes the workspace ID, recorded operator, reason and related subscription term ID when available. Older bookings may show **Not recorded**. Editing a catalog package does not rewrite past bookings.
