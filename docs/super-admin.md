# Super admin setup

Use a dedicated Supabase project for this CRM. The directory includes all Auth users in the project. The super admin can list users and invite new ones. This designation grants no additional access to CRM records.

1. Apply the CRM migrations before creating users. The signup trigger creates an account and owner profile for each new user.
2. In Supabase Authentication, create your own user with a strong password and confirm the email. Copy the user's UUID from Users. An existing verified user with a CRM profile also works.
3. In your private environment file, set SUPER_ADMIN_USER_ID to that UUID and SUPABASE_SERVICE_ROLE_KEY to the server-only service role key. The app expects NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY for the public client. Use the publishable key as the latter value. Restart the app after changes. Leave the admin UUID blank to disable the feature.
4. Set the Supabase Auth Site URL to the exact CRM origin without a trailing slash. For local development use http://localhost:3000. In the **Invite user** email template, use this link so the CRM callback verifies the invitation and opens the password form.

   ```html
   <a href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&amp;type=invite&amp;next=/reset-password">Set your CRM password</a>
   ```

5. Configure email delivery for your recipients. Sign in as the selected admin, open Settings → Super admin → Users and invite a new address. Open the email in a separate browser session, set a password and verify that the new user can sign in and cannot open /settings/users.

Public registration remains available if enabled in Supabase. For invitation-only access, turn off public signups in Supabase Auth. This also affects new users registering via existing workspace invitation links. Use Settings → Members to add an existing user to a shared workspace.
