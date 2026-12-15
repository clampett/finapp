package com.finapp.javabackend.config;

import com.finapp.javabackend.repository.UserSessionRepository;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

@Configuration
@EnableWebSecurity
public class SecurityConfig {

    @Bean
    public SecurityFilterChain filterChain(
        HttpSecurity http,
        UserSessionRepository sessions,
        @Value("${finapp.session.invalidate-on-restart:false}") boolean invalidateOnRestart,
        @Value("${finapp.security.allowed-origins:http://localhost:8080,http://localhost:5173}") String allowedOrigins,
        @Value("${finapp.session.secure:false}") boolean secureCookies
    ) throws Exception {
        // Captured one startup cutoff at database timestamp precision for local launches.
        LocalDateTime sessionCutoff = invalidateOnRestart
            ? LocalDateTime.now().truncatedTo(ChronoUnit.MICROS)
            : null;
        var csrfRepository = new StrictCookieCsrfTokenRepository(secureCookies);
        var csrfHandler = new org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler() {
            @Override public void handle(jakarta.servlet.http.HttpServletRequest request, jakarta.servlet.http.HttpServletResponse response, java.util.function.Supplier<org.springframework.security.web.csrf.CsrfToken> token) {
                super.handle(request, response, token);
                token.get();
            }
        };
        http
            // Disabled servlet-session persistence so a second JSESSIONID
            // could not restore identity after the FinApp tab key was cleared.
            // Enabled framework CSRF on authenticated state changes; public JSON-only auth/compute routes retained origin checks.
            .csrf(csrf -> csrf.csrfTokenRepository(csrfRepository).csrfTokenRequestHandler(csrfHandler).requireCsrfProtectionMatcher(request -> {
                var identity = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
                return identity != null && identity.getPrincipal() instanceof SessionUser && !java.util.Set.of("GET", "HEAD", "OPTIONS", "TRACE").contains(request.getMethod()) && !request.getRequestURI().startsWith("/api/v1/auth/") && !request.getRequestURI().equals("/api/v1/simulate");
            }))
            .sessionManagement(session ->
                session.sessionCreationPolicy(
                    org.springframework.security.config.http.SessionCreationPolicy.STATELESS
                )
            )
            .requestCache(AbstractHttpConfigurer::disable)
            .addFilterBefore(new ApiRequestSecurityFilter(allowedOrigins), org.springframework.security.web.csrf.CsrfFilter.class)
            .addFilterBefore(
                new SessionCookieAuthenticationFilter(sessions, sessionCutoff),
                org.springframework.security.web.csrf.CsrfFilter.class
            )
            .exceptionHandling(errors ->
                errors.authenticationEntryPoint((request, response, error) -> {
                    response.setStatus(401);
                    response.setContentType("application/json");
                    response
                        .getWriter()
                        .write("{\"message\":\"Sign in to access this workspace.\"}");
                }).accessDeniedHandler((request, response, error) -> {
                    response.setStatus(403);
                    response.setContentType("application/json");
                    response.getWriter().write("{\"message\":\"This request is not permitted. Refresh the page and try again.\"}");
                })
            )
            .authorizeHttpRequests(auth ->
                auth
                    // Allowed only internal error dispatches to retain the original 400/403/500 response instead of masking it as a new sign-in failure.
                    .dispatcherTypeMatchers(jakarta.servlet.DispatcherType.ERROR)
                    .permitAll()
                    // Kept demos and authentication entry points public while
                    // requiring the validated session for private graph reads.
                    .requestMatchers("/api/v1/health", "/api/v1/auth/**", "/api/v1/simulate")
                    .permitAll()
                    .requestMatchers(
                        HttpMethod.GET,
                        "/api/v1/graph/1",
                        "/api/v1/graph/2",
                        "/api/v1/graph/3"
                    )
                    .permitAll()
                    // Limited anonymous market access to the public quote routes.
                    .requestMatchers(
                        HttpMethod.GET,
                        "/api/v1/market/stocks",
                        "/api/v1/market/stocks/search",
                        "/api/v1/market/context",
                        "/api/v1/market/news",
                        "/api/v1/market/context/{symbol}/chart",
                        "/api/v1/market/stocks/{symbol}",
                        "/api/v1/market/stocks/{symbol}/chart",
                        "/api/v1/market/crypto",
                        "/api/v1/market/crypto/{symbol}",
                        "/api/v1/market/crypto/{symbol}/chart",
                        "/api/v1/market/currencies",
                        "/api/v1/market/currencies/{code}",
                        "/api/v1/market/diversification"
                    )
                    .permitAll()
                    // Kept the bulk-write route disabled while the UI edits browser drafts.
                    .requestMatchers(HttpMethod.POST, "/api/v1/graph")
                    .denyAll()
                    .anyRequest()
                    .authenticated()
            );

        return http.build();
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        // Industry standard BCrypt hashing algorithm
        return new BCryptPasswordEncoder();
    }
}
