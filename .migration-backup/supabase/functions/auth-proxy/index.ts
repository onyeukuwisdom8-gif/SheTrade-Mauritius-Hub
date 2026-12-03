import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });
}

function publicKey(): string {
  const configured = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (configured) {
    try {
      const values: string[] = [];
      const collectStrings = (value: unknown): void => {
        if (typeof value === "string") {
          values.push(value);
        } else if (Array.isArray(value)) {
          value.forEach(collectStrings);
        } else if (value && typeof value === "object") {
          Object.values(value).forEach(collectStrings);
        }
      };
      collectStrings(JSON.parse(configured));
      const publishableKey = values.find((v) => v.startsWith("sb_publishable_"));
      if (publishableKey) return publishableKey;
    } catch {
      // Fall back below
    }
  }

  const key = Deno.env.get("SUPABASE_ANON_KEY");
  if (!key) throw new Error("Supabase public key is not configured.");
  return key;
}

function anonClient(supabaseUrl: string) {
  return createClient(supabaseUrl, publicKey(), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function authenticatedClient(supabaseUrl: string, accessToken: string) {
  return createClient(supabaseUrl, publicKey(), {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

function getBearerToken(req: Request): string | null {
  const value = req.headers.get('Authorization');
  if (!value?.startsWith('Bearer ')) return null;
  return value.slice(7).trim() || null;
}

// Simple in-DB rate limiter: returns true if allowed, false if rate-limited.
// Uses a lightweight table to track request counts per identifier.
async function checkRateLimit(
  adminClient: ReturnType<typeof createClient>,
  identifier: string,
  maxAttempts: number,
  windowMs: number,
): Promise<boolean> {
  const now = Date.now();
  const windowStart = new Date(now - windowMs);

  // Try to create the rate limit table on first use (idempotent)
  try {
    await adminClient
      .from("rate_limits")
      .select("id")
      .limit(1);
  } catch {
    // Table doesn't exist — skip rate limiting
    return true;
  }

  // Delete expired entries
  await adminClient
    .from("rate_limits")
    .delete()
    .lt("created_at", windowStart.toISOString());

  // Count recent entries for this identifier
  const { count } = await adminClient
    .from("rate_limits")
    .select("*", { count: "exact", head: true })
    .eq("identifier", identifier)
    .gte("created_at", windowStart.toISOString());

  if ((count ?? 0) >= maxAttempts) {
    return false;
  }

  // Insert new entry
  await adminClient.from("rate_limits").insert({
    identifier,
    created_at: new Date(now).toISOString(),
  });

  return true;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  try {
    if (req.method === "GET") {
      const url = new URL(req.url);
      if (url.searchParams.get("action") === "health") {
        return json({
          success: true,
          status: "ok",
          service: "SheTrade-PremiumHub API",
          timestamp: new Date().toISOString(),
        });
      }
      return json({ supabaseUrl, anonKey: publicKey() });
    }

    if (req.method !== "POST") {
      return json({ success: false, code: "METHOD_NOT_ALLOWED", error: "Method not allowed" }, 405);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const body = await req.json();
    const { action } = body;

    // Health check via POST
    if (action === "health") {
      return json({
        success: true,
        status: "ok",
        service: "SheTrade-PremiumHub API",
        timestamp: new Date().toISOString(),
      });
    }

    if (action === "signup") {
      const { email, password, firstName, lastName, username, phone, country, referralCode } = body;

      // Rate limit: max 5 signups per IP per hour
      const clientIp = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
      const allowed = await checkRateLimit(adminClient, `signup:${clientIp}`, 5, 3600000);
      if (!allowed) {
        return json({
          success: false,
          code: "RATE_LIMITED",
          error: "Too many registration attempts. Please try again later.",
        }, 429);
      }

      // Validate required fields
      const missing: string[] = [];
      if (typeof email !== "string" || !email.trim()) missing.push("email");
      if (typeof password !== "string" || !password) missing.push("password");
      if (typeof firstName !== "string" || !firstName.trim()) missing.push("first name");
      if (typeof lastName !== "string" || !lastName.trim()) missing.push("last name");
      if (typeof username !== "string" || !username.trim()) missing.push("username");
      if (missing.length > 0) {
        return json({
          success: false,
          code: "VALIDATION_ERROR",
          error: `Missing required fields: ${missing.join(", ")}`,
        }, 400);
      }

      const cleanEmail = email.trim().toLowerCase();
      const cleanUsername = (username || "").trim().toLowerCase();

      // Validate email format
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return json({
          success: false,
          code: "VALIDATION_ERROR",
          error: "Please enter a valid email address.",
        }, 400);
      }

      // Validate username
      if (cleanUsername.length < 3) {
        return json({
          success: false,
          code: "VALIDATION_ERROR",
          error: "Username must be at least 3 characters.",
        }, 400);
      }
      if (!/^[a-zA-Z0-9_.]+$/.test(cleanUsername)) {
        return json({
          success: false,
          code: "VALIDATION_ERROR",
          error: "Username can only contain letters, numbers, underscores, and dots.",
        }, 400);
      }

      // Validate password strength
      if (password.length < 8) {
        return json({
          success: false,
          code: "VALIDATION_ERROR",
          error: "Password must be at least 8 characters.",
        }, 400);
      }
      if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
        return json({
          success: false,
          code: "VALIDATION_ERROR",
          error: "Password must contain at least one uppercase letter, one lowercase letter, and one number.",
        }, 400);
      }

      // Check username uniqueness
      const { data: existingUser } = await adminClient
        .from("profiles")
        .select("id")
        .ilike("username", cleanUsername)
        .maybeSingle();
      if (existingUser) {
        return json({
          success: false,
          code: "USERNAME_EXISTS",
          error: "This username is already in use.",
        }, 409);
      }

      // Create auth user — auto-confirm email so they can go straight to dashboard
      const { data: signUpData, error: signUpError } = await adminClient.auth.admin.createUser({
        email: cleanEmail,
        password,
        email_confirm: true,
        user_metadata: {
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          username: cleanUsername,
          phone: phone || null,
          country: country || null,
          referral_code: referralCode || null,
        },
      });

      if (signUpError) {
        const msg = signUpError.message.toLowerCase();
        if (msg.includes("already") || msg.includes("registered") || msg.includes("duplicate") || msg.includes("exists")) {
          return json({
            success: false,
            code: "EMAIL_EXISTS",
            error: "An account with this email already exists.",
          }, 409);
        }
        return json({
          success: false,
          code: "DATABASE_ERROR",
          error: signUpError.message,
        }, 400);
      }

      const newUserId = signUpData.user.id;

      // Upsert profile row (handle_new_user trigger may have already created it)
      const { error: profileError } = await adminClient.from("profiles").upsert({
        id: newUserId,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        username: cleanUsername,
        phone: phone || null,
        country: country || null,
        referral_code: referralCode || null,
      }, { onConflict: "id" });

      if (profileError) {
        console.error("Profile upsert error:", profileError.message);
        return json({
          success: false,
          code: "PROFILE_SETUP_FAILED",
          error: "Your account was created, but setup is incomplete. Please contact support.",
        }, 503);
      }

      // Create portfolio with $0 balance — no signup bonus
      const { error: portfolioError } = await adminClient.from("portfolios").upsert({
        user_id: newUserId,
        cash_balance: 0,
        starting_balance: 0,
      }).eq("user_id", newUserId);

      if (portfolioError) {
        console.error("Portfolio setup error:", portfolioError.message);
        return json({
          success: false,
          code: "PORTFOLIO_SETUP_FAILED",
          error: "Your account was created, but setup is incomplete. Please contact support.",
        }, 503);
      }

      // Auto-sign-in the user to get session tokens
      const { data: signInData, error: signInError } = await adminClient.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (signInError || !signInData.session) {
        console.error("Auto sign-in failed:", signInError?.message);
        return json({
          success: true,
          userId: newUserId,
          email: cleanEmail,
          verificationRequired: false,
          message: "Account created. Please sign in to continue.",
        });
      }

      return json({
        success: true,
        userId: newUserId,
        email: cleanEmail,
        verificationRequired: false,
        accessToken: signInData.session.access_token,
        refreshToken: signInData.session.refresh_token,
        message: "Account created successfully.",
      });
    }

    if (action === "resend-code") {
      const { email } = body;
      if (!email) {
        return json({ success: false, code: "VALIDATION_ERROR", error: "Email is required." }, 400);
      }
      const cleanEmail = email.trim().toLowerCase();

      // Rate limit: max 3 resend attempts per email per 10 minutes
      const allowed = await checkRateLimit(adminClient, `resend:${cleanEmail}`, 3, 600000);
      if (!allowed) {
        return json({
          success: false,
          code: "RATE_LIMITED",
          error: "Too many code requests. Please wait a few minutes before trying again.",
        }, 429);
      }

      const { error: otpError } = await anonClient(supabaseUrl).auth.signInWithOtp({
        email: cleanEmail,
        options: { shouldCreateUser: false },
      });

      if (otpError) {
        console.error("OTP resend failed:", otpError.message);
        return json({
          success: false,
          code: "SERVER_UNAVAILABLE",
          error: "We could not send a new verification email. Please try again.",
        }, 502);
      }

      return json({ success: true, message: "A new verification code has been sent." });
    }

    if (action === "verify-code") {
      const { email, code } = body;
      if (!email || !code) {
        return json({
          success: false,
          code: "VALIDATION_ERROR",
          error: "Email and verification code are required.",
        }, 400);
      }
      const cleanEmail = email.trim().toLowerCase();
      const cleanCode = code.trim();

      // Rate limit: max 10 verification attempts per email per hour
      const allowed = await checkRateLimit(adminClient, `verify:${cleanEmail}`, 10, 3600000);
      if (!allowed) {
        return json({
          success: false,
          code: "RATE_LIMITED",
          error: "Too many verification attempts. Please request a new code.",
        }, 429);
      }

      const { data: verifyData, error: verifyError } = await anonClient(supabaseUrl).auth.verifyOtp({
        email: cleanEmail,
        token: cleanCode,
        type: "email",
      });

      if (verifyError) {
        const message = verifyError.message.toLowerCase();
        if (message.includes("expired")) {
          return json({
            success: false,
            code: "VALIDATION_ERROR",
            error: "This verification code has expired. Please request a new one.",
          }, 410);
        }
        return json({
          success: false,
          code: "VALIDATION_ERROR",
          error: "Incorrect verification code. Please try again.",
        }, 401);
      }

      // Mark audit row as used
      const userId = verifyData.user?.id;
      if (userId) {
        await adminClient
          .from("email_verification_codes")
          .update({ used_at: new Date().toISOString() })
          .eq("user_id", userId)
          .is("used_at", null);
      }

      const accessToken = verifyData.session?.access_token;
      const refreshToken = verifyData.session?.refresh_token;

      return json({
        success: true,
        message: "Email verified successfully.",
        accessToken,
        refreshToken,
      });
    }

    if (action === "signin") {
      const { email, password } = body;
      if (typeof email !== "string" || !email.trim() || typeof password !== "string" || !password) {
        return json({
          success: false,
          code: "VALIDATION_ERROR",
          error: "Email and password are required.",
        }, 400);
      }

      const { data: signInData, error: signInError } = await adminClient.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (signInError || !signInData.user || !signInData.session) {
        const msg = signInError?.message?.toLowerCase() || '';
        if (msg.includes('email not confirmed') || msg.includes('email_not_confirmed')) {
          return json({
            success: false,
            code: "EMAIL_NOT_VERIFIED",
            error: "Please verify your email before signing in.",
            email: email.trim().toLowerCase(),
          }, 403);
        }
        return json({
          success: false,
          code: "INVALID_CREDENTIALS",
          error: "Invalid email or password.",
        }, 401);
      }

      const { data: profile, error: profileReadError } = await adminClient
        .from('profiles')
        .select('id, first_name, last_name, username, phone, country, is_admin, status, role, created_at, updated_at, last_login_at')
        .eq('id', signInData.user.id)
        .maybeSingle();

      if (profileReadError || !profile) {
        console.error('Profile lookup failed:', profileReadError?.message || 'profile missing');
        return json({
          success: false,
          code: 'PROFILE_UNAVAILABLE',
          error: 'Your account profile is temporarily unavailable. Please try again.',
        }, 503);
      }

      if (profile.status === 'SUSPENDED' || profile.status === 'BANNED') {
        return json({
          success: false,
          code: "FORBIDDEN",
          error: "This account is not available. Please contact support.",
        }, 403);
      }

      const { error: loginUpdateError } = await adminClient
        .from('profiles')
        .update({ last_login_at: new Date().toISOString() })
        .eq('id', signInData.user.id);

      if (loginUpdateError) {
        console.error('Last login update failed:', loginUpdateError.message);
      }

      return json({
        success: true,
        accessToken: signInData.session.access_token,
        refreshToken: signInData.session.refresh_token,
        user: {
          id: signInData.user.id,
          firstName: profile?.first_name ?? '',
          lastName: profile?.last_name ?? '',
          username: profile?.username ?? null,
          email: signInData.user.email ?? '',
          role: profile?.role ?? (profile?.is_admin ? 'ADMIN' : 'USER'),
        },
      });
    }

    if (action === "logout") {
      const accessToken = getBearerToken(req);
      if (accessToken) {
        const userClient = authenticatedClient(supabaseUrl, accessToken);
        await userClient.auth.signOut();
      }
      return json({ success: true });
    }

    if (action === "me" || action === "dashboard") {
      const accessToken = getBearerToken(req);
      if (!accessToken) {
        return json({ success: false, code: 'UNAUTHORIZED', error: 'Authentication required.' }, 401);
      }

      const userClient = authenticatedClient(supabaseUrl, accessToken);
      const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
      if (authError || !authData.user) {
        return json({ success: false, code: 'UNAUTHORIZED', error: 'Authentication required.' }, 401);
      }

      const { data: profile, error: profileError } = await userClient
        .from('profiles')
        .select('id, first_name, last_name, username, phone, country, is_admin, status, role, created_at, updated_at, last_login_at, account_locked, account_lock_message, withdrawal_locked, withdrawal_lock_message')
        .eq('id', authData.user.id)
        .maybeSingle();

      if (profileError || !profile || profile.status === 'SUSPENDED' || profile.status === 'BANNED') {
        return json({ success: false, code: 'FORBIDDEN', error: 'You do not have permission to access this resource.' }, 403);
      }

      const safeUser = {
        id: authData.user.id,
        firstName: profile.first_name,
        lastName: profile.last_name,
        username: profile.username,
        email: authData.user.email ?? '',
        phone: profile.phone,
        country: profile.country,
        emailVerified: Boolean(authData.user.email_confirmed_at),
        status: profile.status,
        role: profile.role ?? (profile.is_admin ? 'ADMIN' : 'USER'),
        accountLocked: Boolean(profile.account_locked),
        accountLockMessage: profile.account_lock_message ?? '',
        withdrawalLocked: Boolean(profile.withdrawal_locked),
        withdrawalLockMessage: profile.withdrawal_lock_message ?? '',
      };

      if (action === 'me') {
        return json({ success: true, user: safeUser });
      }

      const { data: wallet, error: walletError } = await userClient.rpc('ensure_wallet');
      if (walletError) {
        console.error('ensure wallet failed:', walletError.message);
        return json({ success: false, code: 'SERVER_UNAVAILABLE', error: 'Unable to load your account.' }, 503);
      }

      // Fetch portfolio so the dashboard has the authoritative balance alongside the wallet
      const { data: portfolioData, error: portfolioError } = await userClient
        .from('portfolios')
        .select('cash_balance, starting_balance, trading_balance, admin_total_balance_override, admin_cash_balance, admin_starting_balance, admin_trading_balance, admin_equity_override, admin_pnl_override, admin_portfolio_value_override, admin_override_active')
        .eq('user_id', authData.user.id)
        .maybeSingle();

      if (portfolioError) {
        console.error('dashboard portfolio failed:', portfolioError.message);
      }

      const { data: recentTransactions, error: transactionsError } = await userClient
        .from('wallet_transactions')
        .select('id, type, amount, currency, status, description, created_at, tx_id, reference_id, direction, balance_after')
        .eq('user_id', authData.user.id)
        .order('created_at', { ascending: false })
        .limit(10);

      if (transactionsError) {
        console.error('dashboard transactions failed:', transactionsError.message);
        return json({ success: false, code: 'SERVER_UNAVAILABLE', error: 'Unable to load your account.' }, 503);
      }

      const { data: holdings, error: holdingsError } = await userClient
        .from('portfolio_holdings')
        .select('id, symbol, name, category, quantity, entry_price, current_price_override, pnl_override, is_active, created_at, updated_at')
        .eq('user_id', authData.user.id)
        .eq('is_active', true)
        .order('sort_order', { ascending: true });

      if (holdingsError) {
        console.error('dashboard holdings failed:', holdingsError.message);
        return json({ success: false, code: 'SERVER_UNAVAILABLE', error: 'Unable to load your account.' }, 503);
      }

      return json({
        success: true,
        user: safeUser,
        account: wallet,
        portfolio: portfolioData ?? null,
        recentTransactions: recentTransactions ?? [],
        investments: holdings ?? [],
      });
    }

    if (action === "lookup-email") {
      const { username } = body;
      if (!username || typeof username !== "string") {
        return json({ success: false, code: "VALIDATION_ERROR", error: "Username is required." }, 400);
      }

      const { data: profile } = await adminClient
        .from("profiles")
        .select("id")
        .ilike("username", username.trim().toLowerCase())
        .maybeSingle();

      if (!profile) {
        return json({ success: false, code: "NOT_FOUND", error: "User not found." }, 404);
      }

      const { data: userData, error: userError } = await adminClient.auth.admin.getUserById(profile.id);
      if (userError || !userData.user?.email) {
        return json({ success: false, code: "NOT_FOUND", error: "User not found." }, 404);
      }

      return json({ email: userData.user.email });
    }

    if (action === "reset-password") {
      const { email } = body;
      if (!email) {
        return json({ success: false, code: "VALIDATION_ERROR", error: "Email is required." }, 400);
      }

      const { error: resetError } = await adminClient.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: `${req.headers.get("origin") || "https://forex-trading-platfo-g3qu.bolt.host"}/?mode=reset`,
      });

      if (resetError) {
        return json({ success: false, code: "UNKNOWN_ERROR", error: resetError.message }, 400);
      }

      return json({ success: true, message: "Password reset email sent." });
    }

    if (action === "update-password") {
      const { accessToken, newPassword } = body;
      if (!accessToken || !newPassword) {
        return json({
          success: false,
          code: "VALIDATION_ERROR",
          error: "Access token and new password are required.",
        }, 400);
      }

      const userClient = createClient(supabaseUrl, publicKey(), {
        auth: { autoRefreshToken: false, persistSession: false },
        global: { headers: { Authorization: `Bearer ${accessToken}` } },
      });

      const { error: updateError } = await userClient.auth.updateUser({
        password: newPassword,
      });

      if (updateError) {
        return json({ success: false, code: "UNKNOWN_ERROR", error: updateError.message }, 400);
      }

      return json({ success: true, message: "Password updated successfully." });
    }

    return json({ success: false, code: "UNKNOWN_ERROR", error: "Unknown action." }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : "An unexpected error occurred.";
    console.error("auth-proxy error:", message);
    return json({ success: false, code: "SERVER_UNAVAILABLE", error: "Something went wrong while creating your account. Please try again." }, 500);
  }
});
