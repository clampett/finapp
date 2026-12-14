package com.finapp.javabackend.config;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRepository;

/** Preserved cookie attributes across servlet versions while retaining Spring's CSRF tokens. */
public final class StrictCookieCsrfTokenRepository implements CsrfTokenRepository {
    private static final String REQUEST_TOKEN = StrictCookieCsrfTokenRepository.class.getName() + ".token";
    private static final Object REMOVED = new Object();
    private final CookieCsrfTokenRepository delegate = CookieCsrfTokenRepository.withHttpOnlyFalse();
    private final boolean secure;

    public StrictCookieCsrfTokenRepository(boolean secure) {
        this.secure = secure;
    }

    @Override
    public CsrfToken generateToken(HttpServletRequest request) {
        return delegate.generateToken(request);
    }

    @Override
    public CsrfToken loadToken(HttpServletRequest request) {
        Object current = request.getAttribute(REQUEST_TOKEN);
        if (current == REMOVED) return null;
        if (current instanceof CsrfToken token) return token;
        return delegate.loadToken(request);
    }

    @Override
    public void saveToken(CsrfToken token, HttpServletRequest request, HttpServletResponse response) {
        // Preserved token rotation within the current request even while its incoming cookie still contained the old value.
        request.setAttribute(REQUEST_TOKEN, token == null ? REMOVED : token);
        // Serialized SameSite explicitly instead of relying on the servlet's optional cookie attributes.
        var cookie = ResponseCookie.from("XSRF-TOKEN", token == null ? "" : token.getToken())
            .httpOnly(false)
            .secure(secure)
            .sameSite("Strict")
            .path("/");
        if (token == null) cookie.maxAge(0);
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.build().toString());
    }
}
