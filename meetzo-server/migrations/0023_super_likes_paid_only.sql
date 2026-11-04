-- 0023 -- Super Likes are a paid gesture, so free accounts start with none.
--
-- `profiles.super_likes_remaining` was created in 0001 with `DEFAULT 1`, and no
-- profile-creating INSERT listed the column, so every account that has ever been
-- signed up inherited one free Super Like. The API then refilled that column on
-- every profile read, which made the balance effectively unlimited -- while the
-- plan copy, the deck gating and the paywall all say Super Likes come from
-- Premium (5 per week) or a top-up pack.
--
-- SQLite cannot change a column default without rebuilding the table, so the
-- code now writes the quota columns explicitly at signup and this file clears
-- the inherited default from accounts that provably never paid: no fulfilled
-- payment, no captured payment row and no Premium term. Anyone who did pay for
-- Super Likes or Premium keeps the credits they bought.

UPDATE profiles
   SET super_likes_remaining = 0
 WHERE COALESCE(super_likes_remaining, 0) <> 0
   AND COALESCE(premium_status, 'inactive') <> 'active'
   AND COALESCE(plan_tier, 'free') NOT IN ('premium', 'premium_monthly', 'premium_yearly')
   AND NOT EXISTS (
     SELECT 1 FROM payments p
      WHERE p.uid = profiles.uid
        AND LOWER(COALESCE(p.status, '')) IN ('captured', 'paid', 'succeeded', 'completed', 'refunded')
   )
   AND NOT EXISTS (
     SELECT 1 FROM payment_fulfillments f WHERE f.uid = profiles.uid
   );
