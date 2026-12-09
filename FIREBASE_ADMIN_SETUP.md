# Firebase account approval setup

The app now uses Firebase Authentication and Realtime Database rules for shared
accounts. Local SecureStore accounts are no longer authorization records.

## Configure Firebase before publishing the rules

1. In Firebase Console, enable **Authentication → Sign-in method → Email/Password**.
2. In Realtime Database, add:
   - `system/initialAdminEmail`: the admin email previously provided, in
     lowercase (Security Rules compare it exactly).
   - `system/deviceUid`: the UID of the dedicated ESP32 account you create next.
   Leave `system/adminUid` unset; the verified matching admin account claims it
   once during sign-in.
3. Create a dedicated Email/Password account for the ESP32 in Firebase
   Authentication. In the sketch at
   `C:\Users\nguye\Downloads\sketch_nov28a\sketch_nov28a.ino`, fill
   `FIREBASE_DEVICE_EMAIL` and `FIREBASE_DEVICE_PASSWORD`, then upload it.
   The Firebase API key is already configured there.
4. Publish the contents of [`database.rules.json`](./database.rules.json) in
   **Realtime Database → Rules**. Do this after updating the sketch: anonymous
   database access will be denied, so an ESP32 still using anonymous REST
   requests can no longer read or write device data.

## First sign-in and member approval

1. Register in the app with the configured admin email and verify it using the
   email link. Sign in again; only this verified email can claim the initial
   admin UID.
2. Other people can register and verify their emails. They remain pending until
   the admin approves them from **Thành viên**. Revoking approval takes effect
   through the live Firebase rules and member listener.

The admin email is configured in the database, not hardcoded in the app. Do not
set `system/adminUid` manually unless recovering an existing initialization;
that value is intentionally write-once from the matching verified account.
