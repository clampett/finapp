package com.finapp.javabackend.controller;

import com.finapp.javabackend.config.SessionUser;
import com.finapp.javabackend.dto.AuthRequest;
import com.finapp.javabackend.dto.AuthResponse;
import com.finapp.javabackend.dto.GoogleAuthResult;
import com.finapp.javabackend.dto.GoogleUserInfo;
import com.finapp.javabackend.model.entity.AuthToken;
import com.finapp.javabackend.model.entity.User;
import com.finapp.javabackend.model.entity.UserSession;
import com.finapp.javabackend.repository.AuthTokenRepository;
import com.finapp.javabackend.repository.UserRepository;
import com.finapp.javabackend.repository.UserSessionRepository;
import com.finapp.javabackend.service.EmailService;
import com.finapp.javabackend.service.GoogleAuthService;
import com.finapp.javabackend.service.StockService;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private static final Logger log = LoggerFactory.getLogger(AuthController.class);

    @Value("${finapp.session.secure:false}")
    private boolean secureSessionCookie;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private UserSessionRepository userSessionRepository;

    @Autowired
    private EmailService emailService;

    @Autowired
    private AuthTokenRepository authTokenRepository;

    @Autowired(required = false)
    private StockService stockService;

    @Autowired
    private GoogleAuthService googleAuthService;

    @Value("${google.client.id:}")
    private String googleClientId;

    @GetMapping("/google/config")
    public ResponseEntity<Map<String, Object>> googleConfig() {
        if (googleClientId == null || googleClientId.isBlank()) {
            return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .body(Map.of("enabled", false));
        }
        String nonce = UUID.randomUUID().toString();
        // Bound the signed Google nonce to this browser with an expiring HttpOnly cookie.
        ResponseCookie challenge = ResponseCookie.from("finapp_google_nonce", nonce)
            .httpOnly(true)
            .secure(secureSessionCookie)
            .path("/api/v1/auth/google")
            .sameSite("Strict")
            .maxAge(600)
            .build();
        return ResponseEntity.ok()
            .header(HttpHeaders.CACHE_CONTROL, "no-store")
            .header(HttpHeaders.SET_COOKIE, challenge.toString())
            .body(Map.of("enabled", true, "clientId", googleClientId.trim(), "nonce", nonce));
    }

    @PostMapping("/google")
    public ResponseEntity<AuthResponse> googleAuth(
        @RequestBody Map<String, String> request,
        HttpServletRequest httpRequest
    ) {
        String idTokenString = request.get("token");
        if (
            idTokenString == null ||
            idTokenString.trim().isEmpty() ||
            idTokenString.length() > 20000
        ) {
            return ResponseEntity.badRequest().body(
                new AuthResponse("Google ID token is required", null)
            );
        }

        String nonce = null;
        if (httpRequest.getCookies() != null) {
            for (Cookie cookie : httpRequest.getCookies()) {
                if (cookie.getName().equals("finapp_google_nonce")) {
                    nonce = cookie.getValue();
                    break;
                }
            }
        }
        if (nonce == null || !nonce.matches("[a-f0-9-]{36}")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(
                new AuthResponse("Refresh Google sign-in and try again.", null)
            );
        }
        try {
            Optional<GoogleUserInfo> userInfoOpt = googleAuthService.verifyToken(
                idTokenString,
                nonce
            );
            if (userInfoOpt.isEmpty()) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(
                    new AuthResponse("Invalid or expired Google token", null)
                );
            }

            GoogleUserInfo userInfo = userInfoOpt.get();
            if (userInfo.email() == null || !userInfo.emailVerified()) {
                return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(
                    new AuthResponse("Unverified email from Google account", null)
                );
            }

            GoogleAuthResult authResult;
            try {
                authResult = googleAuthService.authenticateOrCreateUser(
                    userInfo,
                    httpRequest.getRemoteAddr()
                );
            } catch (DataIntegrityViolationException collision) {
                // Retried after a competing account transaction committed its unique email or subject.
                authResult = googleAuthService.authenticateOrCreateUser(
                    userInfo,
                    httpRequest.getRemoteAddr()
                );
            }

            ResponseCookie cookie = ResponseCookie.from("finapp_session", authResult.sessionToken())
                .httpOnly(true)
                .secure(secureSessionCookie)
                .path("/")
                .sameSite("Strict")
                .build();

            if (stockService != null) {
                final Long uid = authResult.userId();
                CompletableFuture.runAsync(() -> {
                    try {
                        stockService.updateAllStockPricesForUser(uid);
                    } catch (Exception ignored) {}
                });
            }

            return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .header(HttpHeaders.SET_COOKIE, cookie.toString())
                .header(
                    HttpHeaders.SET_COOKIE,
                    ResponseCookie.from("finapp_google_nonce", "")
                        .httpOnly(true)
                        .secure(secureSessionCookie)
                        .path("/api/v1/auth/google")
                        .sameSite("Strict")
                        .maxAge(0)
                        .build()
                        .toString()
                )
                .body(
                    new AuthResponse(
                        "Google login successful",
                        authResult.userId()
                    ).withSessionToken(authResult.sessionToken())
                );
        } catch (ResponseStatusException e) {
            return ResponseEntity.status(e.getStatusCode()).body(
                new AuthResponse(e.getReason(), null)
            );
        } catch (DataIntegrityViolationException e) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(
                new AuthResponse(
                    "Account setup changed while signing in. Please try Google again.",
                    null
                )
            );
        } catch (Exception e) {
            log.error("Google authentication processing failed", e);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(
                new AuthResponse("Google authentication failed. Please try again.", null)
            );
        }
    }

    @PostMapping("/register")
    @Transactional
    public ResponseEntity<AuthResponse> register(@RequestBody AuthRequest request) {
        // Checked the same input limits enforced by the UI and database. The
        // BCrypt limit was measured in UTF-8 bytes rather than Java characters.
        if (
            request.getUsername() == null ||
            request.getEmail() == null ||
            request.getPassword() == null ||
            request.getUsername().isBlank() ||
            request.getUsername().trim().length() > 50 ||
            // Limited email length before matching and prevented regex backtracking
            // with possessive quantifiers, avoiding repeated work on crafted input.
            request.getEmail().trim().length() > 255 ||
            !request.getEmail().trim().matches("[^\\s@]++@[^\\s@.]++\\.[^\\s@]++") ||
            // Password check
            request.getPassword().codePointCount(0, request.getPassword().length()) < 12 ||
            request.getPassword().getBytes(StandardCharsets.UTF_8).length > 72
        ) {
            return ResponseEntity.badRequest().body(
                new AuthResponse(
                    "Enter a username, valid email, and password of at least 12 characters and at most 72 UTF-8 bytes.",
                    null
                )
            );
        }
        request.setUsername(request.getUsername().trim());
        request.setEmail(request.getEmail().trim());
        // 1. Check if user already exists
        if (
            userRepository.findByUsername(request.getUsername()).isPresent() ||
            userRepository.findByEmail(request.getEmail()).isPresent()
        ) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(
                new AuthResponse("Username or email already exists", null)
            );
        }

        // 2. Create and hash the user
        User newUser = new User();
        newUser.setUsername(request.getUsername());
        newUser.setEmail(request.getEmail());
        newUser.setPasswordHash(passwordEncoder.encode(request.getPassword()));
        newUser.setIsArchetype(false);
        newUser.setIsEmailVerified(false);

        User savedUser = userRepository.save(newUser);

        // Grouped account and verification-token writes in one transaction so
        // delivery failure could not commit an account without its pending code.

        // 3. Generate verification token and send code (prints to terminal via EmailService)
        String code = emailService.generateSixDigitCode();
        AuthToken authToken = new AuthToken();
        authToken.setUser(savedUser);
        authToken.setToken(code);
        authToken.setTokenType("EMAIL_VERIFICATION");
        authToken.setExpiresAt(LocalDateTime.now().plusMinutes(15));
        authTokenRepository.save(authToken);

        emailService.sendVerificationEmail(savedUser.getEmail(), code);

        return ResponseEntity.ok(
            new AuthResponse(
                "Account created. Enter your verification code to continue.",
                savedUser.getId()
            )
        );
    }

    @PostMapping("/verify-email")
    @Transactional
    public ResponseEntity<AuthResponse> verifyEmail(@RequestBody Map<String, String> request) {
        // Required an account-bound, unexpired six-digit token. Equal code values
        // issued to different users therefore remained separate verification records.
        String token = request.get("token");
        Long userId = verificationUserId(request);
        if (userId == null || token == null || !token.matches("[0-9]{6}")) {
            return ResponseEntity.badRequest().body(
                new AuthResponse(
                    "Open verification from your registration or sign in again to continue.",
                    null
                )
            );
        }
        Optional<AuthToken> authTokenOpt = authTokenRepository.findByUserIdAndTokenAndTokenType(
            userId,
            token,
            "EMAIL_VERIFICATION"
        );

        if (
            authTokenOpt.isEmpty() ||
            authTokenOpt.get().getExpiresAt().isBefore(LocalDateTime.now())
        ) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(
                new AuthResponse("Invalid or expired verification code", null)
            );
        }

        AuthToken authToken = authTokenOpt.get();
        User user = authToken.getUser();
        user.setIsEmailVerified(true);
        userRepository.save(user);

        // Delete the token once used
        authTokenRepository.deleteByUserIdAndTokenType(user.getId(), "EMAIL_VERIFICATION");

        return ResponseEntity.ok(new AuthResponse("Email successfully verified", user.getId()));
    }

    private Long verificationUserId(Map<String, String> request) {
        try {
            long id = Long.parseLong(request.getOrDefault("userId", ""));
            return id > 0 ? id : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    @PostMapping("/resend-verification")
    @Transactional
    public ResponseEntity<AuthResponse> resendVerification(
        @RequestBody Map<String, String> request
    ) {
        // Replaced all pending email-verification tokens for this account before
        // issuing the new code, preventing older resends from remaining usable.
        Long userId = verificationUserId(request);
        Optional<User> found = userId == null ? Optional.empty() : userRepository.findById(userId);
        if (found.isEmpty() || Boolean.TRUE.equals(found.get().getIsEmailVerified())) {
            return ResponseEntity.badRequest().body(
                new AuthResponse("No pending verification. Register or sign in to continue.", null)
            );
        }
        User user = found.get();
        authTokenRepository.deleteByUserIdAndTokenType(userId, "EMAIL_VERIFICATION");
        authTokenRepository.flush();
        String code = emailService.generateSixDigitCode();
        AuthToken token = new AuthToken();
        token.setUser(user);
        token.setToken(code);
        token.setTokenType("EMAIL_VERIFICATION");
        token.setExpiresAt(LocalDateTime.now().plusMinutes(15));
        authTokenRepository.save(token);
        emailService.sendVerificationEmail(user.getEmail(), code);
        // Kept delivery details out of the customer-facing response.
        return ResponseEntity.ok(
            new AuthResponse(
                "A new verification code was requested. Use the latest code to continue.",
                userId
            )
        );
    }

    @PostMapping("/forgot-password")
    @Transactional
    public ResponseEntity<AuthResponse> forgotPassword(@RequestBody Map<String, String> request) {
        String email = request.get("email");
        if (email == null || email.trim().length() > 255 || !email.trim().matches("[^\\s@]++@[^\\s@.]++\\.[^\\s@]++")) {
            return ResponseEntity.ok(new AuthResponse("If that email exists, a password reset code has been sent.", null));
        }
        Optional<User> userOpt = userRepository.findByEmail(email.trim());

        // For security reasons, don't reveal if the email exists or not in the response message
        if (userOpt.isPresent()) {
            User user = userOpt.get();
            // Replaced earlier reset codes so resends did not accumulate valid credentials.
            authTokenRepository.deleteByUserIdAndTokenType(user.getId(), "PASSWORD_RESET");
            authTokenRepository.flush();
            String code = emailService.generateSixDigitCode();

            AuthToken authToken = new AuthToken();
            authToken.setUser(user);
            authToken.setToken(code);
            authToken.setTokenType("PASSWORD_RESET");
            authToken.setExpiresAt(LocalDateTime.now().plusMinutes(15));
            authTokenRepository.save(authToken);

            emailService.sendVerificationEmail(user.getEmail(), code);
        }

        return ResponseEntity.ok(
            new AuthResponse("If that email exists, a password reset code has been sent.", null)
        );
    }

    @PostMapping("/reset-password")
    @Transactional
    public ResponseEntity<AuthResponse> resetPassword(@RequestBody Map<String, String> request) {
        String email = request.get("email");
        String code = request.get("token");
        String password = request.get("password");
        if (password == null || password.codePointCount(0, password.length()) < 12 || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            return ResponseEntity.badRequest().body(new AuthResponse("Enter a password of at least 12 characters and at most 72 UTF-8 bytes.", null));
        }
        if (email == null || email.length() > 255 || code == null || !code.matches("[0-9]{6}")) {
            return invalidReset();
        }
        // Locked the account before consuming a code so concurrent replays could not both succeed.
        var matches = userRepository.findAllByEmailIgnoreCase(email.trim());
        if (matches.size() != 1) return invalidReset();
        User user = matches.get(0);
        var pending = authTokenRepository.findByUserIdAndTokenAndTokenType(user.getId(), code, "PASSWORD_RESET");
        if (pending.isEmpty() || !pending.get().getExpiresAt().isAfter(LocalDateTime.now()) || Boolean.TRUE.equals(user.getIsArchetype())) return invalidReset();
        user.setPasswordHash(passwordEncoder.encode(password));
        userRepository.save(user);
        authTokenRepository.deleteByUserIdAndTokenType(user.getId(), "PASSWORD_RESET");
        userSessionRepository.deleteByUserId(user.getId());
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store")
            .body(new AuthResponse("Password updated. Sign in with your new password.", null));
    }

    private ResponseEntity<AuthResponse> invalidReset() {
        return ResponseEntity.badRequest().body(new AuthResponse("Invalid or expired reset code.", null));
    }

    @PostMapping("/login")
    public ResponseEntity<AuthResponse> login(
        @RequestBody AuthRequest request,
        HttpServletRequest httpRequest
    ) {
        // Rejected oversized credentials before database work or BCrypt processing.
        if (request.getUsername() == null || request.getUsername().isBlank() || request.getUsername().length() > 50 || request.getPassword() == null || request.getPassword().getBytes(StandardCharsets.UTF_8).length > 72) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(new AuthResponse("Invalid credentials", null));
        }
        // 1. Fetch user by username
        Optional<User> userOpt = userRepository.findByUsername(request.getUsername());

        if (userOpt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(
                new AuthResponse("Invalid credentials", null)
            );
        }

        User user = userOpt.get();

        // 2. Validate BCrypt hash
        if (
            request.getPassword() == null ||
            user.getPasswordHash() == null ||
            !passwordEncoder.matches(request.getPassword(), user.getPasswordHash())
        ) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(
                new AuthResponse("Invalid credentials", null)
            );
        }

        if (!Boolean.TRUE.equals(user.getIsEmailVerified())) {
            // Returned the pending account ID only after its password had been
            // checked, allowing the UI to resume verification without logging in.
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(
                new AuthResponse("Verify your account before signing in.", user.getId())
            );
        }

        // 3. Generate a secure session token
        String sessionToken = UUID.randomUUID().toString();

        // 4. Save session to database (expires in 24 hours)
        UserSession session = new UserSession();
        session.setUser(user);
        session.setToken(sessionToken);
        session.setIpAddress(httpRequest.getRemoteAddr());
        session.setExpiresAt(LocalDateTime.now().plusHours(24));
        userSessionRepository.save(session);

        // 5. Build Secure HttpOnly Cookie
        ResponseCookie cookie = ResponseCookie.from("finapp_session", sessionToken)
            .httpOnly(true)
            .secure(secureSessionCookie)
            .path("/")
            .sameSite("Strict")
            .build();

        // 6. Update user's stock prices asynchronously upon login
        if (stockService != null) {
            final Long uid = user.getId();
            CompletableFuture.runAsync(() -> {
                try {
                    stockService.updateAllStockPricesForUser(uid);
                } catch (Exception ignored) {}
            });
        }

        return ResponseEntity.ok()
            .header(HttpHeaders.CACHE_CONTROL, "no-store")
            .header(HttpHeaders.SET_COOKIE, cookie.toString())
            .body(
                new AuthResponse("Login successful", user.getId()).withSessionToken(sessionToken)
            );
    }

    @GetMapping("/session")
    public ResponseEntity<AuthResponse> currentSession(Authentication authentication) {
        // Confirmed the authenticated principal for the dashboard's startup and
        // history-cache checks, without trusting browser-stored account metadata.
        if (
            authentication == null || !(authentication.getPrincipal() instanceof SessionUser user)
        ) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(
                new AuthResponse("Sign in again.", null)
            );
        }
        return ResponseEntity.ok()
            .header(HttpHeaders.CACHE_CONTROL, "no-store")
            .body(new AuthResponse("Signed in", user.id()));
    }

    @PostMapping("/logout")
    @Transactional
    public ResponseEntity<Void> logout(
        @RequestBody Map<String, String> request,
        @CookieValue(name = "finapp_session", required = false) String cookieToken
    ) {
        // Made logout repeatable: a token already deleted by an earlier request
        // still produced a successful empty response rather than a sign-out error.
        String token = request.get("sessionToken");
        // Revoke only the supplied tab session. A delayed request must not revoke a newer login.
        if (
            token == null || !token.matches("[a-fA-F0-9-]{36}")
        ) return ResponseEntity.noContent().build();
        userSessionRepository.deleteByToken(token);
        var response = ResponseEntity.noContent();
        if (token.equals(cookieToken)) {
            ResponseCookie expired = ResponseCookie.from("finapp_session", "")
                .httpOnly(true)
                .secure(secureSessionCookie)
                .path("/")
                .sameSite("Strict")
                .maxAge(0)
                .build();
            response.header(HttpHeaders.SET_COOKIE, expired.toString());
        }
        return response.build();
    }
}
