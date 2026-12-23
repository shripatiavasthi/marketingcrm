# Super admin setup

Use a dedicated Supabase project for this CRM. The super admin lands on the subscriber dashboard at `/super-admin`. Select **Open my WACRM** to enter the personal workspace. Use **Settings → Super admin console** to return. Regular workspace admins stay on the CRM dashboard. The dashboard counts every other workspace, including self-signups and invitations, regardless of billing status. A workspace counts as active when a current member checked in during the last seven days. Subusers are current members other than the owner. Pending invitations exclude accepted and expired team links. Reload for updated numbers. Treat this login as privileged. It can change sign-in credentials across all workspaces.

1. Apply the CRM migrations through `071_super_admin_profiles.sql` before enabling the console. The signup trigger creates an account and owner profile for each new user.
2. In Supabase Authentication, create your own user with a strong password and confirm the email. Copy the user's UUID from Users. An existing verified user with a CRM profile also works.
3. In your private environment file, set SUPER_ADMIN_USER_ID to that UUID and SUPABASE_SERVICE_ROLE_KEY to the server-only service role key. The app expects NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY for the public client. Use the publishable key as the latter value. Restart the app after changes. Leave the admin UUID blank to disable the feature.
4. Set the Supabase Auth Site URL and `NEXT_PUBLIC_SITE_URL` to the same public CRM origin without a trailing slash. Allow that origin in Supabase Auth Redirect URLs. CRM invitations use the configured origin, then the Vercel production domain, then the Supabase default. Invitations sent directly from Supabase use its Site URL. For local development use http://localhost:3000. In the **Invite user** email template, use this link so the CRM callback verifies the invitation and opens the password form.

   ```html
   <a href="{{ if .RedirectTo }}{{ .RedirectTo }}{{ else }}{{ .SiteURL }}{{ end }}/auth/callback?token_hash={{ .TokenHash }}&amp;type=invite&amp;next=/reset-password">Set your CRM password</a>
   ```

5. Configure email delivery for your recipients. Sign in as the selected admin, open the standalone super admin console and invite a new address. Open the email in a separate browser session, set a password and verify that the new user can sign in and cannot open `/super-admin`.

Public registration remains available if enabled in Supabase. For invitation-only access, turn off public signups in Supabase Auth. This also affects new users registering via existing workspace invitation links. Use Settings → Members to add an existing user to a shared workspace.

## Manage profiles

Select **Add admin or member** to create a confirmed login with a password. Choose **New workspace** to create an owner, or select an existing workspace and assign Admin, Agent or Viewer. No invitation is sent. Share the password through a secure channel. **Invite admin** remains available for email onboarding.

Open **Profiles** to search by name, sign-in email, workspace or role. Use the pencil to change a name or member role, the envelope to replace a login email, and the key to set a password. Email changes take effect immediately. Setting a password also confirms pending accounts. Existing passwords cannot be viewed.

To delete a login, select the trash icon and type its sign-in email. Deleting a member retains shared CRM records and reassigns authorship to the workspace owner. Deleting an owner permanently removes their workspace and its CRM data. Transfer ownership or remove other members first. Accounts that own Storage files require file cleanup or transfer before deletion. The super admin cannot delete their own account here.
