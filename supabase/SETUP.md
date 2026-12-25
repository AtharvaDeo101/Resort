# Setting up the shared records

About the keys: the **Project URL** and the **publishable key** are safe to share. The **secret key** and the **database password** open everything. Never put those in the app, in a message or on GitHub.

1. On supabase.com, create an account and a new project. Choose the **Mumbai** region.
2. Open **SQL Editor**, paste all of `supabase/setup.sql`, and press **Run**.
3. Open **Authentication, Users**, and add a user for yourself with your email and a password. Tick the option that confirms the email.
4. Back in **SQL Editor**, run this line with your own email and name:

   ```sql
   select private.make_owner('you@example.com', 'Your Name');
   ```

5. In the **Authentication** settings, turn off **Allow new users to sign up**.
6. Copy `.env.example` to `.env.local` and fill in the Project URL and the publishable key. Git ignores `.env.local`.
7. Start the app again and sign in. Choose made-up guests to try it.

## Staff

- **New person:** add them in **Authentication, Users**. Then in the app open Settings, People, and give them access. They can change their password from their name at the top.
- **Someone leaves:** in Settings, People, untick **Can open the records**. Their screen closes within seconds.
- **Forgotten password:** delete that user in Supabase, add them again, and give access again. What they did stays in the activity list.

## Backups

The free plan has no backups. Paid plans back up the records but not the scanned IDs, so also use Settings, Records and backup, which saves both in one locked file.

## After changing `setup.sql`

Run the whole file again. Records stay. `npm test` checks its rules on a real Postgres on this computer.
